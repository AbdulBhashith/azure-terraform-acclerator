package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"

	"github.com/tfai/hcl-engine/internal/inspect"
	"github.com/tfai/hcl-engine/internal/merge"
)

type inspectRequest struct {
	Files map[string]string `json:"files"`
}

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: hcl-engine <inspect|merge>")
		os.Exit(2)
	}
	raw, err := io.ReadAll(os.Stdin)
	if err != nil {
		fmt.Fprintf(os.Stderr, "stdin read error: %v\n", err)
		os.Exit(1)
	}

	switch os.Args[1] {
	case "inspect":
		var req inspectRequest
		if err := json.Unmarshal(raw, &req); err != nil {
			fmt.Fprintf(os.Stderr, "invalid inspect JSON: %v\n", err)
			os.Exit(1)
		}
		res := inspect.InspectFiles(req.Files)
		_ = json.NewEncoder(os.Stdout).Encode(res)
	case "merge":
		var req merge.MergeRequest
		if err := json.Unmarshal(raw, &req); err != nil {
			fmt.Fprintf(os.Stderr, "invalid merge JSON: %v\n", err)
			os.Exit(1)
		}
		res := merge.Merge(req)
		_ = json.NewEncoder(os.Stdout).Encode(res)
	default:
		fmt.Fprintf(os.Stderr, "unknown command: %s\n", os.Args[1])
		os.Exit(2)
	}
}
