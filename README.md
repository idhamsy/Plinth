# Plinth

A plinth is the base a sculpture stands on. This one is for [Sculta](https://github.com/wrong-nebula/sculta): run its 3D modeling tools on your own small VM and use them from Claude or any other app that supports remote MCP.

Sculta's MCP servers only work on the computer they run on. This project puts them behind one HTTPS address, protected by a token:

- **One connector for everything:** modeling, CAD, 3D print checks, stress analysis and sheet metal.
- **Separate scenes:** each connection gets its own, so people don't change each other's work.
- **Files in and out:** download links that expire after 1 hour, and uploads up to 100 MB.
- **Safe updates:** each new Sculta version is built and tested first. If the test fails, the old version keeps running.

This is an independent project, not made by the Sculta team. It contains none of Sculta's code; the installer downloads that from Sculta's own repository.

## What you need

- Debian or Ubuntu with systemd, and root access. 64-bit Intel, AMD or ARM.
- An HTTPS address that reaches the VM.
- No GPU.

| Size | Good for |
|---|---|
| 1 CPU, 2 GB memory, 20 GB disk | One person. A Sculta build takes 5 to 10 minutes |
| 2 CPUs, 4 GB memory, 20 GB disk | A few people, or faster updates |

An open connection uses about 20 MB of memory. Building Sculta is the heavy part, at about 1.6 GB, so the installer adds temporary swap on small machines.

## Install

```bash
git clone https://github.com/idhamsy/plinth
cd plinth
sudo ./install.sh --url https://sculta.example.com
```

Then forward HTTPS to port 8090 on the VM itself.

**On [Zipbox](https://zipbox.ai):** create a preview of port 8090 with the label `mcp`. For a box called `my-box`, the address to pass to `--url` is `https://mcp--my-box.zbox.sh`.

**On any other VM:** point a domain at it and use a proxy such as [Caddy](https://caddyserver.com), which gets the certificate for you. This is the whole Caddyfile:

```
sculta.example.com {
	reverse_proxy 127.0.0.1:8090
}
```

Options: `--ref main` follows Sculta's newest code instead of its releases, `--auto-update` checks for updates weekly, `--no-blender` skips Blender, and `--port` changes the local port. To change a setting later, run the installer again.

## Connect Claude

1. Show your token with `sudo cat /etc/plinth/token`. Treat it like a password.
2. In Claude, open [Connectors](https://claude.ai/customize/connectors) and choose **Add**, then **Add custom connector**.
3. Enter your address with `/mcp` at the end, such as `https://sculta.example.com/mcp`.
4. Choose **API key**, paste the token, and send it as `Authorization` or `X-API-Key`.

For Claude Code:

```bash
claude mcp add --transport http sculta https://sculta.example.com/mcp --header "Authorization: Bearer YOUR_TOKEN"
```

Then ask: *"Use Sculta to make an 80 × 50 × 6 mm plate with four 5.5 mm corner holes. Show me a preview and give me the STEP file."*

To use your own file, upload it, then refer to it by name:

```bash
curl -T part.step -H "X-API-Key: YOUR_TOKEN" https://sculta.example.com/files/part.step
```

## Update

```bash
sudo plinth-update          # the version you chose at install (the latest release by default)
sudo plinth-update v0.6.0   # a specific version, also to go back
```

Updating restarts Sculta, which clears open scenes. Exported files stay. Tools that Sculta adds to its existing servers appear by themselves. If Sculta adds a whole new server, add a line for it in [`app/servers.json`](app/servers.json).

A weekly GitHub check installs the latest release and the newest code on a clean VM, to catch Sculta changes that break this setup.

To update this project itself, run `git pull` and then `sudo ./install.sh`.

## Good to know

- **Scenes are temporary.** They clear after 30 idle minutes or a restart. Export what you want to keep.
- **Exported files are never deleted for you.** They're in `/srv/plinth/work`.
- **Everyone with the token shares that folder.** Use one install per person or team you don't want to share files with.
- **A download link works for anyone who has it** until it expires.
- **Very detailed models are hard on STEP.** A million faces made a 1.4 GB file and needed all the memory of a 2 GB machine. Use GLB, STL or 3MF for those.
- **Sculta limits imports** to 200,000 triangles per mesh, whatever the size of your VM.
- **FBX** isn't available through MCP. On the VM, run `sculta convert part.glb -o part.fbx` (needs Blender).
- **`sheet_fold`** ignores its `out` option in Sculta 0.6.0, so it saves no file.

## How it works

```
Claude ── HTTPS ──> your proxy ──> gateway.mjs ──> supergateway ──> merge.mjs ──> Sculta's MCP servers
                                   token, files    one process      one tool
                                                   per session      list
```

The services run as users without login or root rights and can write only to the work folder. Sculta is compiled by a separate user that can't read your token or files.

To change the token, delete it and run the installer again:

```bash
sudo rm /etc/plinth/token && sudo ./install.sh
```

If something goes wrong, look at `sudo journalctl -u plinth-gateway -u plinth-mcp`.

## License

[MIT](LICENSE). Sculta is a separate project with its own MIT license.
