package inspect

import (
	"fmt"
	"path/filepath"
	"sort"
	"strings"

	"github.com/hashicorp/hcl/v2"
	"github.com/hashicorp/hcl/v2/hclsyntax"
	"github.com/hashicorp/hcl/v2/hclwrite"
)

type ModuleRef struct {
	File    string `json:"file"`
	Name    string `json:"name"`
	Source  string `json:"source"`
	Version string `json:"version,omitempty"`
}

type ResourceRef struct {
	File string `json:"file"`
	Type string `json:"type"`
	Name string `json:"name"`
}

type NamedDecl struct {
	File string `json:"file"`
	Name string `json:"name"`
}

type ParseError struct {
	File    string `json:"file"`
	Summary string `json:"summary"`
	Detail  string `json:"detail"`
	Line    int    `json:"line"`
}

type InspectionResult struct {
	Modules           []ModuleRef  `json:"modules"`
	Resources         []ResourceRef `json:"resources"`
	DataSources       []ResourceRef `json:"dataSources"`
	Variables         []NamedDecl  `json:"variables"`
	Outputs           []NamedDecl  `json:"outputs"`
	LocalsKeys        []NamedDecl  `json:"localsKeys"`
	TfvarsKeys        []NamedDecl  `json:"tfvarsKeys"`
	RequiredProviders []string     `json:"requiredProviders"`
	HasBackend        bool         `json:"hasBackend"`
	ParseErrors       []ParseError `json:"parseErrors"`
}

func extractStringAttr(block *hclwrite.Block, attrName string) string {
	attr := block.Body().GetAttribute(attrName)
	if attr == nil {
		return ""
	}
	raw := strings.TrimSpace(string(attr.Expr().BuildTokens(nil).Bytes()))
	return strings.Trim(raw, "\"")
}

func InspectFiles(files map[string]string) InspectionResult {
	res := InspectionResult{
		Modules:           []ModuleRef{},
		Resources:         []ResourceRef{},
		DataSources:       []ResourceRef{},
		Variables:         []NamedDecl{},
		Outputs:           []NamedDecl{},
		LocalsKeys:        []NamedDecl{},
		TfvarsKeys:        []NamedDecl{},
		RequiredProviders: []string{},
		ParseErrors:       []ParseError{},
	}

	paths := make([]string, 0, len(files))
	for p := range files {
		paths = append(paths, p)
	}
	sort.Strings(paths)

	providerSet := map[string]bool{}

	for _, filePath := range paths {
		ext := strings.ToLower(filepath.Ext(filePath))
		if ext != ".tf" && ext != ".tfvars" {
			continue
		}
		src := []byte(files[filePath])
		_, syntaxDiags := hclsyntax.ParseConfig(src, filePath, hcl.Pos{Line: 1, Column: 1})
		if syntaxDiags.HasErrors() {
			for _, d := range syntaxDiags {
				if d.Severity == hcl.DiagError {
					line := 0
					if d.Subject != nil {
						line = d.Subject.Start.Line
					}
					res.ParseErrors = append(res.ParseErrors, ParseError{
						File:    filePath,
						Summary: d.Summary,
						Detail:  d.Detail,
						Line:    line,
					})
				}
			}
			continue
		}

		parsed, writeDiags := hclwrite.ParseConfig(src, filePath, hcl.Pos{Line: 1, Column: 1})
		if writeDiags.HasErrors() {
			res.ParseErrors = append(res.ParseErrors, ParseError{
				File:    filePath,
				Summary: writeDiags.Error(),
				Detail:  "hclwrite parse failure",
				Line:    1,
			})
			continue
		}

		body := parsed.Body()
		if ext == ".tfvars" {
			for name := range body.Attributes() {
				res.TfvarsKeys = append(res.TfvarsKeys, NamedDecl{File: filePath, Name: name})
			}
			continue
		}

		for _, block := range body.Blocks() {
			labels := block.Labels()
			switch block.Type() {
			case "module":
				if len(labels) >= 1 {
					res.Modules = append(res.Modules, ModuleRef{
						File:    filePath,
						Name:    labels[0],
						Source:  extractStringAttr(block, "source"),
						Version: extractStringAttr(block, "version"),
					})
				}
			case "resource":
				if len(labels) >= 2 {
					res.Resources = append(res.Resources, ResourceRef{
						File: filePath,
						Type: labels[0],
						Name: labels[1],
					})
				}
			case "data":
				if len(labels) >= 2 {
					res.DataSources = append(res.DataSources, ResourceRef{
						File: filePath,
						Type: labels[0],
						Name: labels[1],
					})
				}
			case "variable":
				if len(labels) >= 1 {
					res.Variables = append(res.Variables, NamedDecl{File: filePath, Name: labels[0]})
				}
			case "output":
				if len(labels) >= 1 {
					res.Outputs = append(res.Outputs, NamedDecl{File: filePath, Name: labels[0]})
				}
			case "locals":
				for k := range block.Body().Attributes() {
					res.LocalsKeys = append(res.LocalsKeys, NamedDecl{File: filePath, Name: k})
				}
			case "terraform":
				for _, nested := range block.Body().Blocks() {
					if nested.Type() == "backend" {
						res.HasBackend = true
					}
					if nested.Type() == "required_providers" {
						for provName := range nested.Body().Attributes() {
							providerSet[provName] = true
						}
					}
				}
			}
		}
	}

	for p := range providerSet {
		res.RequiredProviders = append(res.RequiredProviders, p)
	}
	sort.Strings(res.RequiredProviders)
	sort.Slice(res.TfvarsKeys, func(i, j int) bool {
		return fmt.Sprintf("%s:%s", res.TfvarsKeys[i].File, res.TfvarsKeys[i].Name) <
			fmt.Sprintf("%s:%s", res.TfvarsKeys[j].File, res.TfvarsKeys[j].Name)
	})
	return res
}
