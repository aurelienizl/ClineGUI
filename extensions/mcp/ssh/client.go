package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"time"
)

// A configured destination is fixed for this MCP registration. A model may
// omit it or repeat it but cannot redirect a configured password.
func (in *arguments) resolve() error {
	host, user, password := os.Getenv("SSH_HOST"), os.Getenv("SSH_USER"), os.Getenv("SSH_PASSWORD")
	if host != "" {
		if user != "" && !strings.Contains(host, "@") {
			host = user + "@" + host
		}
		if in.Host != "" && in.Host != host && in.Host != os.Getenv("SSH_HOST") {
			return errors.New("Use the configured SSH_HOST or omit host.")
		}
		in.Host = host
	} else if user != "" && in.Host != "" && !strings.Contains(in.Host, "@") {
		in.Host = user + "@" + in.Host
	}
	if !destination.MatchString(in.Host) {
		return errors.New("Specify an SSH alias, hostname or IP, optionally prefixed with user@.")
	}
	if password != "" && (host == "" || !strings.Contains(host, "@")) {
		return errors.New("SSH_PASSWORD requires SSH_HOST and an explicit account (SSH_USER or user@host).")
	}
	if strings.ContainsAny(password, "\r\n") {
		return errors.New("SSH_PASSWORD must be a single line.")
	}
	if host != "" && password == "" && os.Getenv("SSH_PORT") == "" && in.Port != nil {
		return errors.New("Omit port for the configured SSH destination, or configure SSH_PORT.")
	}
	if p := os.Getenv("SSH_PORT"); p != "" || password != "" {
		if p == "" {
			p = "22"
		}
		port, err := strconv.Atoi(p)
		if err != nil || in.Port != nil && *in.Port != port {
			return errors.New("Use the configured SSH port.")
		}
		in.Port = &port
	}
	if in.Port != nil && (*in.Port < 1 || *in.Port > 65535) {
		return errors.New("Choose an SSH port between 1 and 65535.")
	}
	return nil
}

// OpenSSH starts this same executable in askpass mode. Never answer host key,
// passphrase or interactive challenges with an account password.
func askpass() bool {
	if os.Getenv("CLINE_SSH_ASKPASS") != "1" {
		return false
	}
	if len(os.Args) != 2 || !strings.HasSuffix(strings.ToLower(strings.TrimSpace(os.Args[1])), "password:") {
		os.Exit(1)
	}
	fmt.Println(os.Getenv("CLINE_SSH_PASSWORD"))
	return true
}

func (in arguments) client(ctx context.Context, subsystem bool, command string) (*exec.Cmd, error) {
	program := systemSSH()
	if _, err := os.Stat(program); err != nil {
		return nil, errors.New("OpenSSH client unavailable. Install the system OpenSSH client or enable it in Windows Optional Features.")
	}
	args := []string{"-T", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", "-o", "ClearAllForwardings=yes", "-o", "ForwardAgent=no", "-o", "PermitLocalCommand=no"}
	if file := os.Getenv("SSH_CONFIG"); file != "" {
		args = append(args, "-F", file)
	}
	if in.Port != nil {
		args = append(args, "-p", strconv.Itoa(*in.Port))
	}
	env := os.Environ()
	if os.Getenv("SSH_PASSWORD") != "" {
		self, err := os.Executable()
		if err != nil {
			return nil, err
		}
		args = append(args, "-o", "BatchMode=no", "-o", "PreferredAuthentications=password", "-o", "NumberOfPasswordPrompts=1", "-o", "ProxyCommand=none", "-o", "ControlPath=none")
		// Avoid accidentally forwarding SSH_PASSWORD through a user's SendEnv SSH_*.
		env = slices.DeleteFunc(env, func(v string) bool { key, _, _ := strings.Cut(v, "="); return strings.EqualFold(key, "SSH_PASSWORD") })
		env = append(env, "CLINE_SSH_PASSWORD="+os.Getenv("SSH_PASSWORD"), "CLINE_SSH_ASKPASS=1", "SSH_ASKPASS="+self, "SSH_ASKPASS_REQUIRE=force", "DISPLAY=clinegui:0")
	} else {
		args = append(args, "-o", "BatchMode=yes")
		if file := os.Getenv("SSH_IDENTITY_FILE"); file != "" {
			args = append(args, "-i", file, "-o", "IdentitiesOnly=yes")
		}
	}
	if subsystem {
		args = append(args, "-s")
	}
	cmd := exec.CommandContext(ctx, program, append(args, "--", in.Host, command)...)
	configureProcess(cmd)
	cmd.Env = env
	cmd.WaitDelay = 2 * time.Second
	return cmd, nil
}

func (s *service) execute(ctx context.Context, in arguments, stdout, stderr io.Writer) (int, error) {
	if in.Shell != "" {
		return s.shells.execute(ctx, in, stdout)
	}
	cmd, err := in.client(ctx, false, in.Command)
	if err != nil {
		return 0, err
	}
	cmd.Stdout, cmd.Stderr = stdout, stderr
	if err := cmd.Run(); err != nil {
		if exit, ok := errors.AsType[*exec.ExitError](err); ok {
			return exit.ExitCode(), nil
		}
		return 0, errors.New("OpenSSH could not execute the command. Check the client installation and connection.")
	}
	return 0, nil
}

// SFTP and persistent shells use an OpenSSH subprocess with two pipes.
type pipe struct {
	cmd    *exec.Cmd
	input  io.WriteCloser
	output io.ReadCloser
}

func (in arguments) openPipe(ctx context.Context, subsystem bool, command string) (*pipe, error) {
	cmd, err := in.client(ctx, subsystem, command)
	if err != nil {
		return nil, err
	}
	input, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		input.Close()
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		input.Close()
		output.Close()
		return nil, err
	}
	return &pipe{cmd, input, output}, nil
}
func (p *pipe) close() {
	p.input.Close()
	p.output.Close()
	p.cmd.Process.Kill()
	p.cmd.Wait()
}
