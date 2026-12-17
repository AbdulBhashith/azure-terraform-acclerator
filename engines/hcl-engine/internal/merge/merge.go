package merge

import (
	"bytes"
	"fmt"
	"path/filepath"
	"sort"
	"strings"

	"github.com/hashicorp/hcl/v2"
	"github.com/hashicorp/hcl/v2/hclsyntax"
	"github.com/hashicorp/hcl/v2/hclwrite"
)

func stripCommentTokens(tokens hclwrite.Tokens) hclwrite.Tokens {
	out := make(hclwrite.Tokens, 0, len(tokens))
	for _, tok := range tokens {
		if tok.Type == hclsyntax.TokenComment {
			continue
		}
		out = append(out, tok)
	}
	return out
}

type MergeRequest struct {
	ExistingFiles    map[string]string `json:"existingFiles"`
	ProposedFiles    map[string]string `json:"proposedFiles"`
	ResolutionMode   string            `json:"resolutionMode"` // "safe_merge" | "apply_approved_updates"
	ApprovedBlockKeys []string         `json:"approvedBlockKeys,omitempty"`
}

type ConflictItem struct {
	File        string `json:"file"`
	Key         string `json:"key"`
	ExistingHcl string `json:"existingHcl"`
	ProposedHcl string `json:"proposedHcl"`
}

type FileMergeSummary struct {
	File   string `json:"file"`
	Action string `json:"action"` // "created" | "updated" | "unchanged" | "conflict" | "unsafe_parse"
}

type MergeResponse struct {
	Status               string             `json:"status"` // "merged" | "conflict" | "unsafe_parse"
	RequiresManualReview bool               `json:"requiresManualReview"`
	MergedFiles          map[string]string  `json:"mergedFiles"`
	Conflicts            []ConflictItem     `json:"conflicts"`
	AddedKeys            []string           `json:"addedKeys"`
	SkippedDuplicateKeys []string           `json:"skippedDuplicateKeys"`
	UpdatedKeys          []string           `json:"updatedKeys"`
	FileSummaries        []FileMergeSummary `json:"fileSummaries"`
	ParseErrors          []string           `json:"parseErrors"`
}

func normalizeHcl(raw []byte) string {
	formatted := hclwrite.Format(raw)
	return strings.TrimSpace(string(formatted))
}

func blockToBytes(block *hclwrite.Block) []byte {
	f := hclwrite.NewEmptyFile()
	f.Body().AppendBlock(block)
	return bytes.TrimSpace(hclwrite.Format(f.Bytes()))
}

func blockToComparableHcl(block *hclwrite.Block) string {
	stripped := stripCommentTokens(blockToBytesForCompare(block))
	return normalizeHcl(stripped.Bytes())
}

func blockToBytesForCompare(block *hclwrite.Block) hclwrite.Tokens {
	f := hclwrite.NewEmptyFile()
	f.Body().AppendBlock(block)
	return f.BuildTokens(nil)
}

func attrToString(name string, attr *hclwrite.Attribute) string {
	f := hclwrite.NewEmptyFile()
	f.Body().SetAttributeRaw(name, attr.Expr().BuildTokens(nil))
	return strings.TrimSpace(string(hclwrite.Format(f.Bytes())))
}

func blockKey(block *hclwrite.Block) string {
	t := block.Type()
	labels := block.Labels()
	switch t {
	case "module", "variable", "output":
		if len(labels) >= 1 {
			return fmt.Sprintf("%s.%s", t, labels[0])
		}
	case "resource", "data":
		if len(labels) >= 2 {
			return fmt.Sprintf("%s.%s.%s", t, labels[0], labels[1])
		}
	case "provider":
		if len(labels) >= 1 {
			aliasAttr := block.Body().GetAttribute("alias")
			if aliasAttr != nil {
				aliasVal := strings.Trim(strings.TrimSpace(string(aliasAttr.Expr().BuildTokens(nil).Bytes())), "\"")
				return fmt.Sprintf("provider.%s.%s", labels[0], aliasVal)
			}
			return fmt.Sprintf("provider.%s", labels[0])
		}
	case "terraform", "locals":
		return t
	}
	return fmt.Sprintf("%s:%s", t, strings.Join(labels, "."))
}

func parseSafeHcl(content string, filePath string) (*hclwrite.File, error) {
	src := []byte(content)
	_, sDiags := hclsyntax.ParseConfig(src, filePath, hcl.Pos{Line: 1, Column: 1})
	if sDiags.HasErrors() {
		return nil, fmt.Errorf("%s: %s", filePath, sDiags.Error())
	}
	f, wDiags := hclwrite.ParseConfig(src, filePath, hcl.Pos{Line: 1, Column: 1})
	if wDiags.HasErrors() {
		return nil, fmt.Errorf("%s: %s", filePath, wDiags.Error())
	}
	return f, nil
}

func mergeTerraformBlock(
	filePath string,
	existingTf *hclwrite.Block,
	proposedTf *hclwrite.Block,
	approved map[string]bool,
	res *MergeResponse,
) bool {
	changed := false
	// Merge required_version and other top-level attributes inside terraform {}
	propAttrs := proposedTf.Body().Attributes()
	attrNames := make([]string, 0, len(propAttrs))
	for k := range propAttrs {
		attrNames = append(attrNames, k)
	}
	sort.Strings(attrNames)
	for _, k := range attrNames {
		pAttr := propAttrs[k]
		eAttr := existingTf.Body().GetAttribute(k)
		key := fmt.Sprintf("terraform.%s", k)
		if eAttr == nil {
			existingTf.Body().SetAttributeRaw(k, pAttr.Expr().BuildTokens(nil))
			res.AddedKeys = append(res.AddedKeys, key)
			changed = true
			continue
		}
		eNorm := attrToString(k, eAttr)
		pNorm := attrToString(k, pAttr)
		if eNorm == pNorm {
			res.SkippedDuplicateKeys = append(res.SkippedDuplicateKeys, key)
			continue
		}
		if approved[key] {
			existingTf.Body().SetAttributeRaw(k, pAttr.Expr().BuildTokens(nil))
			res.UpdatedKeys = append(res.UpdatedKeys, key)
			changed = true
		} else {
			res.Conflicts = append(res.Conflicts, ConflictItem{
				File:        filePath,
				Key:         key,
				ExistingHcl: eNorm,
				ProposedHcl: pNorm,
			})
		}
	}

	// Merge nested blocks inside terraform {} (required_providers, backend)
	for _, pNested := range proposedTf.Body().Blocks() {
		if pNested.Type() == "required_providers" {
			var eReqProv *hclwrite.Block
			for _, b := range existingTf.Body().Blocks() {
				if b.Type() == "required_providers" {
					eReqProv = b
					break
				}
			}
			if eReqProv == nil {
				existingTf.Body().AppendNewline()
				existingTf.Body().AppendBlock(pNested)
				res.AddedKeys = append(res.AddedKeys, "terraform.required_providers")
				changed = true
				continue
			}
			pMap := pNested.Body().Attributes()
			pNames := make([]string, 0, len(pMap))
			for pn := range pMap {
				pNames = append(pNames, pn)
			}
			sort.Strings(pNames)
			for _, pn := range pNames {
				pAttr := pMap[pn]
				eAttr := eReqProv.Body().GetAttribute(pn)
				key := fmt.Sprintf("terraform.required_providers.%s", pn)
				if eAttr == nil {
					eReqProv.Body().SetAttributeRaw(pn, pAttr.Expr().BuildTokens(nil))
					res.AddedKeys = append(res.AddedKeys, key)
					changed = true
					continue
				}
				eNorm := attrToString(pn, eAttr)
				pNorm := attrToString(pn, pAttr)
				if eNorm == pNorm {
					res.SkippedDuplicateKeys = append(res.SkippedDuplicateKeys, key)
					continue
				}
				if approved[key] {
					eReqProv.Body().SetAttributeRaw(pn, pAttr.Expr().BuildTokens(nil))
					res.UpdatedKeys = append(res.UpdatedKeys, key)
					changed = true
				} else {
					res.Conflicts = append(res.Conflicts, ConflictItem{
						File:        filePath,
						Key:         key,
						ExistingHcl: eNorm,
						ProposedHcl: pNorm,
					})
				}
			}
			continue
		}

		// Handle backend or other nested blocks inside terraform {}
		nKey := fmt.Sprintf("terraform.%s.%s", pNested.Type(), strings.Join(pNested.Labels(), "."))
		var matching *hclwrite.Block
		for _, eb := range existingTf.Body().Blocks() {
			if eb.Type() == pNested.Type() {
				matching = eb
				break
			}
		}
		if matching == nil {
			existingTf.Body().AppendNewline()
			existingTf.Body().AppendBlock(pNested)
			res.AddedKeys = append(res.AddedKeys, nKey)
			changed = true
			continue
		}
		eNorm := blockToComparableHcl(matching)
		pNorm := blockToComparableHcl(pNested)
		if eNorm == pNorm && strings.Join(matching.Labels(), ".") == strings.Join(pNested.Labels(), ".") {
			res.SkippedDuplicateKeys = append(res.SkippedDuplicateKeys, nKey)
			continue
		}
		if approved[nKey] {
			existingTf.Body().RemoveBlock(matching)
			existingTf.Body().AppendNewline()
			existingTf.Body().AppendBlock(pNested)
			res.UpdatedKeys = append(res.UpdatedKeys, nKey)
			changed = true
		} else {
			res.Conflicts = append(res.Conflicts, ConflictItem{
				File:        filePath,
				Key:         nKey,
				ExistingHcl: string(blockToBytes(matching)),
				ProposedHcl: string(blockToBytes(pNested)),
			})
		}
	}

	return changed
}

func mergeLocalsBlock(
	filePath string,
	existingLocals *hclwrite.Block,
	proposedLocals *hclwrite.Block,
	approved map[string]bool,
	res *MergeResponse,
) bool {
	changed := false
	pAttrs := proposedLocals.Body().Attributes()
	keys := make([]string, 0, len(pAttrs))
	for k := range pAttrs {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	for _, k := range keys {
		pAttr := pAttrs[k]
		eAttr := existingLocals.Body().GetAttribute(k)
		key := fmt.Sprintf("locals.%s", k)
		if eAttr == nil {
			existingLocals.Body().SetAttributeRaw(k, pAttr.Expr().BuildTokens(nil))
			res.AddedKeys = append(res.AddedKeys, key)
			changed = true
			continue
		}
		eNorm := attrToString(k, eAttr)
		pNorm := attrToString(k, pAttr)
		if eNorm == pNorm {
			res.SkippedDuplicateKeys = append(res.SkippedDuplicateKeys, key)
			continue
		}
		if approved[key] {
			existingLocals.Body().SetAttributeRaw(k, pAttr.Expr().BuildTokens(nil))
			res.UpdatedKeys = append(res.UpdatedKeys, key)
			changed = true
		} else {
			res.Conflicts = append(res.Conflicts, ConflictItem{
				File:        filePath,
				Key:         key,
				ExistingHcl: eNorm,
				ProposedHcl: pNorm,
			})
		}
	}
	return changed
}

func Merge(req MergeRequest) MergeResponse {
	res := MergeResponse{
		Status:               "merged",
		RequiresManualReview: false,
		MergedFiles:          map[string]string{},
		Conflicts:            []ConflictItem{},
		AddedKeys:            []string{},
		SkippedDuplicateKeys: []string{},
		UpdatedKeys:          []string{},
		FileSummaries:        []FileMergeSummary{},
		ParseErrors:          []string{},
	}

	// Copy all existing files first so untouched files stay intact
	for k, v := range req.ExistingFiles {
		res.MergedFiles[k] = v
	}

	approved := map[string]bool{}
	if req.ResolutionMode == "apply_approved_updates" {
		for _, k := range req.ApprovedBlockKeys {
			approved[k] = true
		}
	}

	proposedPaths := make([]string, 0, len(req.ProposedFiles))
	for p := range req.ProposedFiles {
		proposedPaths = append(proposedPaths, p)
	}
	sort.Strings(proposedPaths)

	for _, filePath := range proposedPaths {
		proposedContent := req.ProposedFiles[filePath]
		ext := strings.ToLower(filepath.Ext(filePath))

		// Non-HCL files (e.g., README.md, YAML pipelines) -> create if absent, conflict if different unless approved
		if ext != ".tf" && ext != ".tfvars" {
			existingContent, exists := req.ExistingFiles[filePath]
			if !exists {
				res.MergedFiles[filePath] = proposedContent
				res.AddedKeys = append(res.AddedKeys, fmt.Sprintf("file.%s", filePath))
				res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "created"})
				continue
			}
			if existingContent == proposedContent {
				res.SkippedDuplicateKeys = append(res.SkippedDuplicateKeys, fmt.Sprintf("file.%s", filePath))
				res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "unchanged"})
				continue
			}
			fKey := fmt.Sprintf("file.%s", filePath)
			if approved[fKey] {
				res.MergedFiles[filePath] = proposedContent
				res.UpdatedKeys = append(res.UpdatedKeys, fKey)
				res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "updated"})
			} else {
				res.Conflicts = append(res.Conflicts, ConflictItem{
					File:        filePath,
					Key:         fKey,
					ExistingHcl: existingContent,
					ProposedHcl: proposedContent,
				})
				res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "conflict"})
			}
			continue
		}

		// Parse proposed HCL first
		proposedAst, err := parseSafeHcl(proposedContent, filePath)
		if err != nil {
			res.Status = "unsafe_parse"
			res.RequiresManualReview = true
			res.ParseErrors = append(res.ParseErrors, err.Error())
			res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "unsafe_parse"})
			continue
		}

		existingContent, exists := req.ExistingFiles[filePath]
		if !exists {
			formatted := string(hclwrite.Format([]byte(proposedContent)))
			res.MergedFiles[filePath] = formatted
			for _, b := range proposedAst.Body().Blocks() {
				res.AddedKeys = append(res.AddedKeys, blockKey(b))
			}
			for attrName := range proposedAst.Body().Attributes() {
				res.AddedKeys = append(res.AddedKeys, fmt.Sprintf("attr.%s", attrName))
			}
			res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "created"})
			continue
		}

		existingAst, err := parseSafeHcl(existingContent, filePath)
		if err != nil {
			res.Status = "unsafe_parse"
			res.RequiresManualReview = true
			res.ParseErrors = append(res.ParseErrors, err.Error())
			res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "unsafe_parse"})
			continue
		}

		conflictsBefore := len(res.Conflicts)
		fileChanged := false

		// Merge top-level attributes (e.g. .tfvars)
		pAttrs := proposedAst.Body().Attributes()
		attrKeys := make([]string, 0, len(pAttrs))
		for k := range pAttrs {
			attrKeys = append(attrKeys, k)
		}
		sort.Strings(attrKeys)
		for _, k := range attrKeys {
			pAttr := pAttrs[k]
			eAttr := existingAst.Body().GetAttribute(k)
			key := fmt.Sprintf("attr.%s", k)
			if eAttr == nil {
				existingAst.Body().SetAttributeRaw(k, pAttr.Expr().BuildTokens(nil))
				res.AddedKeys = append(res.AddedKeys, key)
				fileChanged = true
				continue
			}
			eNorm := attrToString(k, eAttr)
			pNorm := attrToString(k, pAttr)
			if eNorm == pNorm {
				res.SkippedDuplicateKeys = append(res.SkippedDuplicateKeys, key)
				continue
			}
			if approved[key] {
				existingAst.Body().SetAttributeRaw(k, pAttr.Expr().BuildTokens(nil))
				res.UpdatedKeys = append(res.UpdatedKeys, key)
				fileChanged = true
			} else {
				res.Conflicts = append(res.Conflicts, ConflictItem{
					File:        filePath,
					Key:         key,
					ExistingHcl: eNorm,
					ProposedHcl: pNorm,
				})
			}
		}

		// Index existing blocks by blockKey
		existingByKey := map[string]*hclwrite.Block{}
		for _, eb := range existingAst.Body().Blocks() {
			k := blockKey(eb)
			if _, dup := existingByKey[k]; !dup {
				existingByKey[k] = eb
			}
		}

		for _, pb := range proposedAst.Body().Blocks() {
			key := blockKey(pb)
			eb, found := existingByKey[key]
			if !found {
				if len(existingAst.Body().Blocks()) > 0 || len(existingAst.Body().Attributes()) > 0 {
					existingAst.Body().AppendNewline()
				}
				existingAst.Body().AppendBlock(pb)
				existingByKey[key] = pb
				res.AddedKeys = append(res.AddedKeys, key)
				fileChanged = true
				continue
			}

			if pb.Type() == "terraform" {
				if mergeTerraformBlock(filePath, eb, pb, approved, &res) {
					fileChanged = true
				}
				continue
			}
			if pb.Type() == "locals" {
				if mergeLocalsBlock(filePath, eb, pb, approved, &res) {
					fileChanged = true
				}
				continue
			}

			eNorm := blockToComparableHcl(eb)
			pNorm := blockToComparableHcl(pb)
			if eNorm == pNorm {
				res.SkippedDuplicateKeys = append(res.SkippedDuplicateKeys, key)
				continue
			}

			if approved[key] {
				existingAst.Body().RemoveBlock(eb)
				existingAst.Body().AppendNewline()
				existingAst.Body().AppendBlock(pb)
				existingByKey[key] = pb
				res.UpdatedKeys = append(res.UpdatedKeys, key)
				fileChanged = true
			} else {
				res.Conflicts = append(res.Conflicts, ConflictItem{
					File:        filePath,
					Key:         key,
					ExistingHcl: string(blockToBytes(eb)),
					ProposedHcl: string(blockToBytes(pb)),
				})
			}
		}

		if fileChanged {
			res.MergedFiles[filePath] = string(hclwrite.Format(existingAst.Bytes()))
		}
		if len(res.Conflicts) > conflictsBefore {
			res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "conflict"})
		} else if fileChanged {
			res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "updated"})
		} else {
			res.FileSummaries = append(res.FileSummaries, FileMergeSummary{File: filePath, Action: "unchanged"})
		}
	}

	if len(res.ParseErrors) > 0 {
		res.Status = "unsafe_parse"
		res.RequiresManualReview = true
	} else if len(res.Conflicts) > 0 {
		res.Status = "conflict"
		res.RequiresManualReview = true
	}

	return res
}
