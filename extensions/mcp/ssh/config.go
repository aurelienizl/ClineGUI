package main

import (
	"errors"
	"net"
	"os"
	"os/user"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"

	"github.com/kevinburke/ssh_config"
)

// Only local files and the optional agent can supply credentials or trust.
type target struct {
	address, username, knownHosts, hostKeyName string
	jump                                       string
	identities                                 []string
	identitiesOnly                             bool
	agentSocket                                string
}

func route(host string, port *int) ([]target, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, errors.New("Cannot locate the SSH home directory.")
	}
	data, err := os.ReadFile(filepath.Join(home, ".ssh", "config"))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, errors.New("Cannot read ~/.ssh/config.")
	}
	config, err := ssh_config.DecodeBytes(data)
	if err != nil {
		return nil, errors.New("Cannot parse ~/.ssh/config.")
	}
	// Resolve every hop before opening the first connection. Only the user's
	// local config can request a jump, never a tool argument or remote output.
	var hops []target
	var jumps string
	for {
		if len(hops) >= 9 {
			return nil, errors.New("Too many SSH jump hosts. Check ProxyJump for a cycle.")
		}
		t, err := resolve(config, home, host, port)
		if err != nil {
			return nil, err
		}
		hops = append(hops, t)
		// A comma-separated chain supplies the route to its last hop.
		if jumps == "" {
			jumps = t.jump
		}
		if jumps == "" || strings.EqualFold(jumps, "none") {
			break
		}
		i := strings.LastIndexByte(jumps, ',')
		host, port, err = jumpHost(strings.TrimSpace(jumps[i+1:]))
		if err != nil {
			return nil, err
		}
		jumps = jumps[:max(i, 0)]
	}
	slices.Reverse(hops)
	return hops, nil
}

func jumpHost(value string) (string, *int, error) {
	var port *int
	prefix := ""
	if i := strings.LastIndexByte(value, '@'); i >= 0 {
		prefix, value = value[:i+1], value[i+1:]
	}
	if name, p, err := net.SplitHostPort(value); err == nil {
		number, err := strconv.Atoi(p)
		if err != nil || number < 1 || number > 65535 {
			return "", nil, errors.New("Invalid port in ProxyJump.")
		}
		value, port = name, &number
	}
	if strings.HasPrefix(value, "[") && strings.HasSuffix(value, "]") {
		value = value[1 : len(value)-1]
	}
	value = prefix + value
	if !destination.MatchString(value) {
		return "", nil, errors.New("Expected [user@]host[:port] in ProxyJump.")
	}
	return value, port, nil
}

func resolve(config *ssh_config.Config, home, host string, port *int) (target, error) {
	var t target
	username, alias, explicit := strings.Cut(host, "@")
	if !explicit {
		alias, username = host, ""
	}
	get := func(key string) string {
		value, _ := config.Get(alias, key)
		return value
	}
	if proxy := get("ProxyCommand"); proxy != "" && !strings.EqualFold(proxy, "none") {
		return t, errors.New("ProxyCommand is unsupported. Configure an SSH jump host with ProxyJump.")
	}
	t.jump = get("ProxyJump")
	hostname := strings.ReplaceAll(get("HostName"), "%h", alias)
	if hostname == "" {
		hostname = alias
	}
	if username == "" {
		username = get("User")
	}
	if username == "" {
		current, err := user.Current()
		if err != nil {
			return t, errors.New("Specify the SSH account as user@host.")
		}
		username = filepath.Base(current.Username)
	}
	number := 22
	if port != nil {
		number = *port
	} else if value := get("Port"); value != "" {
		configured, err := strconv.Atoi(value)
		if err != nil || configured < 1 || configured > 65535 {
			return t, errors.New("Invalid port in ~/.ssh/config.")
		}
		number = configured
	}
	t.address = net.JoinHostPort(hostname, strconv.Itoa(number))
	t.username = username
	t.hostKeyName = t.address
	if keyAlias := get("HostKeyAlias"); keyAlias != "" {
		// OpenSSH uses the literal alias, without appending the connection port.
		t.hostKeyName = net.JoinHostPort(keyAlias, "22")
	}
	tokens := strings.NewReplacer("%%", "%", "%d", home, "%h", hostname, "%n", alias, "%p", strconv.Itoa(number), "%r", username)
	expand := func(path string) string {
		path = tokens.Replace(path)
		if strings.HasPrefix(path, "~/") {
			return filepath.Join(home, path[2:])
		}
		return path
	}
	t.knownHosts = expand(get("UserKnownHostsFile"))
	if t.knownHosts == "" {
		t.knownHosts = filepath.Join(home, ".ssh", "known_hosts")
	}
	paths, _ := config.GetAll(alias, "IdentityFile")
	if len(paths) == 0 {
		paths = []string{"~/.ssh/id_rsa", "~/.ssh/id_ecdsa", "~/.ssh/id_ed25519"}
	}
	for _, path := range paths {
		if path != "none" {
			t.identities = append(t.identities, expand(path))
		}
	}
	t.identitiesOnly = strings.EqualFold(get("IdentitiesOnly"), "yes")
	switch socket := get("IdentityAgent"); socket {
	case "none":
	case "", "SSH_AUTH_SOCK":
		t.agentSocket = os.Getenv("SSH_AUTH_SOCK")
		if runtime.GOOS == "windows" {
			t.agentSocket = `\\.\pipe\openssh-ssh-agent`
		}
	default:
		if runtime.GOOS != "windows" && filepath.IsAbs(expand(socket)) {
			t.agentSocket = expand(socket)
		}
	}
	return t, nil
}
