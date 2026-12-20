package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/pkg/sftp"
)

const maxText = 256 << 10

func (s *service) files(ctx context.Context, in arguments) (string, error) {
	if !path.IsAbs(in.Path) || strings.ContainsRune(in.Path, 0) {
		return "", errors.New("Provide an absolute remote path.")
	}
	c, err := in.openPipe(ctx, true, "sftp")
	if err != nil {
		return "", err
	}
	defer c.close()
	fs, err := sftp.NewClientPipe(c.output, c.input)
	if err != nil {
		return "", errors.New("Unable to start SFTP. Check the verified host key, authentication and remote SFTP service.")
	}
	defer fs.Close()
	switch in.Action {
	case "list":
		entries, err := fs.ReadDir(in.Path)
		if err != nil {
			return "", err
		}
		var text strings.Builder
		for _, e := range entries {
			if text.Len() > maxText {
				return text.String() + "[Listing truncated]", nil
			}
			fmt.Fprintf(&text, "%s %d %q\n", e.Mode(), e.Size(), e.Name())
		}
		return text.String(), nil
	case "read":
		if in.Offset < 0 || in.Length < 0 || in.Length > maxText {
			return "", errors.New("Invalid byte range.")
		}
		if in.Length == 0 {
			in.Length = maxText
		}
		f, err := fs.Open(in.Path)
		if err != nil {
			return "", err
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil {
			return "", err
		}
		if !info.Mode().IsRegular() || in.Offset > info.Size() {
			return "", errors.New("Choose a regular file and valid offset.")
		}
		b, err := io.ReadAll(io.NewSectionReader(f, in.Offset, int64(in.Length)))
		if err != nil {
			return "", err
		}
		if !utf8.Valid(b) {
			return "", errors.New("Not a UTF-8 range. Adjust the byte boundaries or download the file.")
		}
		rev := ""
		if in.Offset == 0 && int64(len(b)) == info.Size() {
			rev = fmt.Sprintf(" · revision %x", sha256.Sum256(b))
		}
		return fmt.Sprintf("Next offset %d of %d%s\n%s", in.Offset+int64(len(b)), info.Size(), rev, b), nil
	case "write":
		if in.Content == nil || len(*in.Content) > maxText || in.Revision == "" {
			return "", errors.New("Supply content up to 256 KiB and a revision or new.")
		}
		return writeRemote(fs, in, strings.NewReader(*in.Content))
	case "upload", "download":
		if !filepath.IsAbs(in.LocalPath) {
			return "", errors.New("Provide an absolute local path.")
		}
		if in.Action == "upload" {
			f, err := os.Open(in.LocalPath)
			if err != nil {
				return "", err
			}
			defer f.Close()
			info, err := f.Stat()
			if err != nil || !info.Mode().IsRegular() {
				return "", errors.New("Upload a regular file.")
			}
			in.Revision = "new"
			return writeRemote(fs, in, f)
		}
		src, err := fs.Open(in.Path)
		if err != nil {
			return "", err
		}
		defer src.Close()
		info, err := src.Stat()
		if err != nil || !info.Mode().IsRegular() {
			return "", errors.New("Download a regular file.")
		}
		dst, err := os.OpenFile(in.LocalPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if err != nil {
			return "", err
		}
		n, err := io.Copy(dst, src)
		closeErr := dst.Close()
		if err != nil || closeErr != nil || n != info.Size() {
			os.Remove(in.LocalPath)
			return "", errors.New("Download incomplete. Check free space and remote file.")
		}
		return fmt.Sprintf("Downloaded %d bytes.", n), nil
	}
	return "", errors.New("Unknown SFTP action.")
}

func writeRemote(fs *sftp.Client, in arguments, src io.Reader) (string, error) {
	tmp := path.Join(path.Dir(in.Path), ".clinegui-"+rand.Text())
	dst, err := fs.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY)
	if err != nil {
		return "", err
	}
	defer fs.Remove(tmp)
	if err = dst.Chmod(0600); err != nil {
		dst.Close()
		return "", err
	}
	n, err := io.Copy(dst, src)
	closeErr := dst.Close()
	if err != nil {
		return "", err
	}
	if closeErr != nil {
		return "", closeErr
	}
	if in.Revision == "new" {
		err = fs.Rename(tmp, in.Path)
	} else {
		info, err := fs.Lstat(in.Path)
		if err != nil {
			return "", err
		}
		if !info.Mode().IsRegular() || info.Size() > maxText {
			return "", errors.New("Only regular files up to 256 KiB can be replaced.")
		}
		current, err := fs.Open(in.Path)
		if err != nil {
			return "", err
		}
		b, err := io.ReadAll(io.LimitReader(current, maxText+1))
		current.Close()
		if err != nil {
			return "", err
		}
		if fmt.Sprintf("%x", sha256.Sum256(b)) != in.Revision {
			return "", errors.New("Remote file changed. Read the file before writing.")
		}
		if err = fs.Chmod(tmp, info.Mode().Perm()); err != nil {
			return "", err
		}
		if err = fs.PosixRename(tmp, in.Path); err != nil {
			return "", err
		}
	}
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("Wrote %d bytes.", n), nil
}
