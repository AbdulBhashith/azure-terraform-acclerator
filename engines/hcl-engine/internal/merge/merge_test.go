package merge

import (
	"strings"
	"testing"
)

func TestIncrementalModuleAdditionPreservesCommentsAndExistingBlocks(t *testing.T) {
	existing := `# Custom user header comment
module "vnet" {
  source  = "Azure/avm-res-network-virtualnetwork/azurerm"
  version = "0.23.0"
  name    = "vnet-terasmus-asia-dev"
}
`
	proposed := `module "aks" {
  source  = "Azure/avm-res-containerservice-managedcluster/azurerm"
  version = "0.11.0"
  name    = "aks-terasmus-asia-dev"
}
`

	res := Merge(MergeRequest{
		ExistingFiles:  map[string]string{"terraform/main.tf": existing},
		ProposedFiles:  map[string]string{"terraform/main.tf": proposed},
		ResolutionMode: "safe_merge",
	})

	if res.Status != "merged" || res.RequiresManualReview {
		t.Fatalf("expected clean merge, got status=%s conflicts=%+v", res.Status, res.Conflicts)
	}
	merged := res.MergedFiles["terraform/main.tf"]
	if !strings.Contains(merged, "# Custom user header comment") {
		t.Fatalf("expected user comment preserved, got:\n%s", merged)
	}
	if !strings.Contains(merged, `module "vnet"`) || !strings.Contains(merged, `module "aks"`) {
		t.Fatalf("expected both modules present, got:\n%s", merged)
	}

	// Second run must be idempotent (no duplicate module blocks)
	res2 := Merge(MergeRequest{
		ExistingFiles:  map[string]string{"terraform/main.tf": merged},
		ProposedFiles:  map[string]string{"terraform/main.tf": proposed},
		ResolutionMode: "safe_merge",
	})
	if res2.Status != "merged" {
		t.Fatalf("expected idempotent merge, got %s", res2.Status)
	}
	if strings.Count(res2.MergedFiles["terraform/main.tf"], `module "aks"`) != 1 {
		t.Fatalf("duplicate module block appended")
	}
	if len(res2.SkippedDuplicateKeys) != 1 || res2.SkippedDuplicateKeys[0] != "module.aks" {
		t.Fatalf("expected module.aks skipped as duplicate, got %+v", res2.SkippedDuplicateKeys)
	}
}

func TestConflictDetectionAndExplicitApprovalUpdate(t *testing.T) {
	existing := `module "aks" {
  source  = "Azure/avm-res-containerservice-managedcluster/azurerm"
  version = "0.10.0"
  name    = "aks-custom-kept"
}
`
	proposed := `module "aks" {
  source  = "Azure/avm-res-containerservice-managedcluster/azurerm"
  version = "0.11.0"
  name    = "aks-new"
}
`

	blocked := Merge(MergeRequest{
		ExistingFiles:  map[string]string{"terraform/main.tf": existing},
		ProposedFiles:  map[string]string{"terraform/main.tf": proposed},
		ResolutionMode: "safe_merge",
	})
	if blocked.Status != "conflict" || !blocked.RequiresManualReview || len(blocked.Conflicts) != 1 {
		t.Fatalf("expected conflict status, got %+v", blocked)
	}
	if !strings.Contains(blocked.MergedFiles["terraform/main.tf"], "aks-custom-kept") {
		t.Fatalf("existing module should remain untouched on conflict")
	}

	approved := Merge(MergeRequest{
		ExistingFiles:     map[string]string{"terraform/main.tf": existing},
		ProposedFiles:     map[string]string{"terraform/main.tf": proposed},
		ResolutionMode:    "apply_approved_updates",
		ApprovedBlockKeys: []string{"module.aks"},
	})
	if approved.Status != "merged" || approved.RequiresManualReview {
		t.Fatalf("expected approved update to merge cleanly, got %+v", approved)
	}
	if !strings.Contains(approved.MergedFiles["terraform/main.tf"], `"0.11.0"`) {
		t.Fatalf("expected approved update applied, got:\n%s", approved.MergedFiles["terraform/main.tf"])
	}
}

func TestTerraformRequiredProvidersAndTfvarsMerge(t *testing.T) {
	existingVersions := `terraform {
  required_version = ">= 1.13.0, < 2.0.0"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "= 4.81.0"
    }
  }
}
`
	proposedVersions := `terraform {
  required_version = ">= 1.13.0, < 2.0.0"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "= 4.81.0"
    }
    azapi = {
      source  = "Azure/azapi"
      version = "= 2.13.0"
    }
  }
}
`
	res := Merge(MergeRequest{
		ExistingFiles: map[string]string{
			"terraform/versions.tf":             existingVersions,
			"environments/dev/terraform.tfvars": "environment = \"dev\"\n",
		},
		ProposedFiles: map[string]string{
			"terraform/versions.tf":             proposedVersions,
			"environments/dev/terraform.tfvars": "environment = \"dev\"\naks_sku = \"Standard_D4s_v5\"\n",
		},
		ResolutionMode: "safe_merge",
	})

	if res.Status != "merged" {
		t.Fatalf("expected merged versions + tfvars, got %+v", res)
	}
	vOut := res.MergedFiles["terraform/versions.tf"]
	if strings.Count(vOut, "terraform {") != 1 || !strings.Contains(vOut, "azapi") {
		t.Fatalf("expected single terraform block with merged azapi provider, got:\n%s", vOut)
	}
	tfvarsOut := res.MergedFiles["environments/dev/terraform.tfvars"]
	if !strings.Contains(tfvarsOut, "aks_sku") {
		t.Fatalf("expected aks_sku merged into tfvars, got:\n%s", tfvarsOut)
	}
}

func TestMalformedExistingHclHaltsWithUnsafeParse(t *testing.T) {
	malformed := `module "broken" {
  source = "Azure/broken"
  unclosed_brace = {
`
	res := Merge(MergeRequest{
		ExistingFiles:  map[string]string{"terraform/main.tf": malformed},
		ProposedFiles:  map[string]string{"terraform/main.tf": `module "aks" { source = "x" }`},
		ResolutionMode: "safe_merge",
	})
	if res.Status != "unsafe_parse" || !res.RequiresManualReview {
		t.Fatalf("expected unsafe_parse halt, got %+v", res)
	}
	if res.MergedFiles["terraform/main.tf"] != malformed {
		t.Fatalf("malformed file must not be overwritten")
	}
}
