// typst-mcp creates new documents and compiles one workspace source at a time.
package main

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	"clinegui/extensions/internal/mcp"
)

//go:embed template.typ
var template []byte

type object = map[string]any

func tool(name, description string) object {
	path := object{"type": "string", "description": "Workspace-relative .typ file in an existing directory"}
	return object{
		"name": name, "description": description,
		"inputSchema": object{
			"type": "object", "properties": object{"path": path},
			"required": []string{"path"}, "additionalProperties": false,
		},
		"annotations": object{"readOnlyHint": false, "destructiveHint": false, "openWorldHint": false},
	}
}

func main() {
	tools := []object{
		tool("typst_init", "Create a new editable industrial document from the bundled A4 template. Never replaces existing files."),
		tool("typst_compile", "Compile one self-contained Typst source to a new sibling PDF using embedded fonts. No external files or packages. Returns the actual PDF path."),
	}
	mcp.Serve(context.Background(), "typst-mcp", "1", tools, run)
}

func run(ctx context.Context, name string, raw json.RawMessage) (string, bool) {
	var args struct{ Path string }
	if json.Unmarshal(raw, &args) != nil || !filepath.IsLocal(args.Path) || strings.ContainsAny(args.Path, ":\r\n") || filepath.Ext(args.Path) != ".typ" {
		return "Choose a workspace-relative .typ file.", true
	}
	root, err := os.OpenRoot(os.Getenv("CLINEGUI_WORKSPACE"))
	if err != nil {
		return "Open the local workspace first.", true
	}
	defer root.Close()
	path := filepath.Clean(args.Path)
	if name == "typst_init" {
		if save(root, path, template) != nil {
			return "Choose a new .typ name in an existing writable workspace directory.", true
		}
		return "Created " + path, false
	}
	info, err := root.Lstat(path)
	const limit = 2 << 20
	if err != nil || !info.Mode().IsRegular() || info.Size() > limit {
		return "Choose a regular .typ source up to 2 MiB.", true
	}
	file, err := root.Open(path)
	if err != nil {
		return "Cannot open the source.", true
	}
	defer file.Close()
	source, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil || len(source) > limit {
		return "Cannot read the source within 2 MiB.", true
	}
	pdf, problem := compile(ctx, source)
	if problem != "" {
		return problem, true
	}
	base := strings.TrimSuffix(path, ".typ")
	for n := 1; n <= 100; n++ {
		target := base + ".pdf"
		if n > 1 {
			target = fmt.Sprintf("%s-%d.pdf", base, n)
		}
		err = save(root, target, pdf)
		if errors.Is(err, os.ErrExist) {
			continue
		}
		if err != nil {
			break
		}
		return "Compiled " + target, false
	}
	return "Cannot create a new PDF beside the source.", true
}

func save(root *os.Root, path string, data []byte) error {
	f, err := root.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	_, writeErr := f.Write(data)
	if err = errors.Join(writeErr, f.Close()); err != nil {
		root.Remove(path)
	}
	return err
}

type limited struct {
	data  bytes.Buffer
	limit int
}

func (b *limited) Write(p []byte) (int, error) {
	if b.data.Len()+len(p) > b.limit {
		return 0, errors.New("output limit")
	}
	return b.data.Write(p)
}

var location = regexp.MustCompile(":[0-9]+:[0-9]+")

func compile(parent context.Context, source []byte) ([]byte, string) {
	exe, err := os.Executable()
	if err != nil {
		return nil, "Cannot locate bundled Typst."
	}
	binary := filepath.Join(filepath.Dir(exe), "typst")
	if runtime.GOOS == "windows" {
		binary += ".exe"
	}
	dir, err := os.MkdirTemp("", "cline-typst-")
	if err != nil {
		return nil, "Cannot create a private build directory."
	}
	defer os.RemoveAll(dir)
	ctx, cancel := context.WithTimeout(parent, 30*time.Second)
	defer cancel()
	// Only the chosen source enters the compiler. Keep imports, package resolution,
	// user fonts and authentication material out of the build.
	cmd := exec.CommandContext(ctx, binary, "compile",
		"--root", dir, "--ignore-system-fonts",
		"--package-path", dir, "--package-cache-path", dir,
		"--diagnostic-format", "short", "--jobs", "2",
		"--format", "pdf", "-", "-")
	cmd.Dir = dir
	cmd.Env = []string{"HOME=" + dir, "HTTPS_PROXY=http://127.0.0.1:0", "TYPST_CERT=" + filepath.Join(dir, "no-network")}
	cmd.Stdin = bytes.NewReader(source)
	pdf, diagnostic := limited{limit: 32 << 20}, limited{limit: 8192}
	cmd.Stdout, cmd.Stderr = &pdf, &diagnostic
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, "Compilation cancelled or timed out."
		}
		if loc := location.FindString(diagnostic.data.String()); loc != "" {
			return nil, "Typst error at line:column " + loc[1:] + ". Check syntax and use only self-contained content."
		}
		return nil, "Typst compilation failed. Check source, compiler installation and 32 MiB PDF limit."
	}
	if !bytes.HasPrefix(pdf.data.Bytes(), []byte("%PDF-")) {
		return nil, "Expected a PDF."
	}
	return pdf.data.Bytes(), ""
}
