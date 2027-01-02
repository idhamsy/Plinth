# Plinth - Self-Hosted Remote MCP for Sculta 3D Modeling. For Claude, ChatGPT and Any AI App + 1 Command Install

<div align="center">

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/idhamsy/plinth/actions/workflows/ci.yml/badge.svg)](https://github.com/idhamsy/plinth/actions/workflows/ci.yml)
![Remote MCP](https://img.shields.io/badge/MCP-Remote-6E56CF)
![Node.js](https://img.shields.io/badge/Node.js-20+-5FA04E?logo=nodedotjs&logoColor=white)

![Easy Setup](https://img.shields.io/badge/Setup-Easy-brightgreen)
![Debian and Ubuntu](https://img.shields.io/badge/Debian_%2F_Ubuntu-Supported-A81D33?logo=debian&logoColor=white)
![Small VM](https://img.shields.io/badge/Runs_on-1_CPU_%2F_2_GB-success)
![No GPU](https://img.shields.io/badge/GPU-Not_needed-blue)

![GitHub stars](https://img.shields.io/github/stars/idhamsy/plinth?style=social)
![GitHub forks](https://img.shields.io/github/forks/idhamsy/plinth?style=social)

</div>

**3D modeling by chat, even in AI apps that can't run anything on your computer: Claude on the web, iPhone and Android, ChatGPT on the web, and any other app that supports remote MCP.**

A plinth is the base a sculpture stands on. This one is for [Sculta](https://github.com/wrong-nebula/sculta): run its 3D modeling tools on your own small VM and use them from any AI app that supports remote MCP.

Sculta's MCP servers only work on the computer they run on. That's fine for a coding agent on your laptop, but web and phone apps can't reach them. This project puts them behind one HTTPS address, protected by a token, so those apps can. Describe a part in plain words, see a preview in the chat, and download the model.

<div align="center">

<img src="assets/sample-plate.png" alt="A steel plate with five holes, shown from four angles" width="520">

*An 80 × 50 × 6 mm plate, made by asking an AI agent*

</div>

> **Note**: This is an independent project, not made by the Sculta team. It contains none of Sculta's code; the installer downloads that from Sculta's own repository.

## 🌍 Who Is This For?

**You need Plinth if your AI app only supports remote MCP**, or if you want the same 3D tools on every device.

| Where you chat | Sculta on its own | With Plinth | How it connects |
|---|---|---|---|
| **Claude on the web** | ❌ | ✅ | Token or sign-in page |
| **Claude on iPhone, iPad and Android** | ❌ | ✅ | Add it on the web once, then it's on your phone |
| **ChatGPT on the web** | ❌ | ✅ | Sign-in page |
| **Cloud agents** that take a remote MCP address | ❌ | ✅ | Token or sign-in page |
| **Claude Desktop, Claude Code, Codex, Cursor, VS Code** | ✅ | ✅ | Token or sign-in page |

> **Only use a desktop or coding app on one computer?** You may not need Plinth. [Sculta runs there directly](https://github.com/wrong-nebula/sculta#connect-your-ai-agent), for free and without a server. Plinth still helps if you want to share it, or keep the work off your computer.

## ✨ Features

### 🚀 Core Features

- **Works Where Local Tools Can't**: Web, phone and cloud AI apps, through one address
- **Not Tied to One AI**: Claude, ChatGPT, Codex, Cursor, VS Code and other apps that support remote MCP
- **One Connector for Everything**: Modeling, CAD, 3D print checks, stress analysis and sheet metal
- **Separate Scenes**: Each chat gets its own, so people don't change each other's work, and you can keep refining a model in the same chat
- **Saved Projects**: Save a model by name, then reopen it in any later chat or app and keep changing it
- **Interactive 3D**: See the model in 3D right in the chat where the app supports it, or open it from a link on any phone or computer. Rotate it, check its size, and view it in your room
- **Previews**: The AI gets an image of each model, so it can see and fix its own work
- **Small VM, No GPU**: 40 chats with small models used under 100 MB of memory in our test

### 📁 Files In and Out

- **File List**: Ask "what models do I have?" in any chat
- **Download Links**: Get a link to any exported file. It expires after 1 hour
- **Uploads**: Bring your own STEP or mesh files, up to 100 MB
- **Product Photos** (optional): Get a studio-style picture of your model, with glass and liquids handled for you
- **Labels and Stickers** (optional): Design one by chat and get PDF, SVG and DXF files at real size
- **Movement** (optional): Open a lid, spin a wheel or make a figure walk, and play it in the 3D view
- **Nature** (optional): Make trees, rocks and small landscapes for games and scenes
- **Many Formats**: GLB, STEP, STL, 3MF, OBJ, SVG, PNG and more. `.blend` and `.fbx` need Blender, which is optional

### 🔄 Safe Updates

- **Tested First**: Each new Sculta version is built and tested before it's used. If the test fails, the old version keeps running
- **Go Back Any Time**: Switch to an earlier Sculta version with one command, if it passes the test
- **Automatic if You Want**: Turn on a weekly update check with one option
- **New Tools Appear by Themselves**: Tools that Sculta adds to its existing servers need no changes here
- **Weekly Compatibility Check**: GitHub installs the latest release (on Intel/AMD and ARM) and the newest code (on Intel/AMD) on clean VMs, to catch Sculta changes that break this setup

### 🔐 Security

- **Token Protected**: Only people and apps with your token can use the tools. Links are the exception: anyone with a download link can use it for 1 hour, and with a 3D or photo link for up to 24 hours
- **Sign-In Page**: Apps that can't store a token, such as ChatGPT, send you to a page where you paste it once. They get their own access, which ends when you change the token, and never see the token itself
- **Limited Access**: The services run without root rights or internet access, and can write only to the work folder and their own temporary files
- **Isolated Updates**: New Sculta versions are built and tested in throwaway sandboxes that can't see your token or files

## 🎯 Built for Every Need

- **🖨️ 3D Printing**: Design a part, check that it's printable, and export 3MF or STL
- **⚙️ Mechanical Parts**: Make brackets, plates and enclosures, and export STEP for CAD
- **🔩 Engineering Checks**: Run quick stress analysis, ISO fits and bend calculations
- **🎮 Web, Games and AR**: Export GLB models
- **📱 On the Go**: Ask for a part from your phone, and open the file on your computer
- **👥 Small Teams**: Share one server, each person with their own scene

## 🧩 What You Get

| Sculta server | What it does |
|---|---|
| `sculta-mcp` | Build, inspect, undo and export models |
| `sculta-cad` | Read STEP files, check CNC parts, solve sketches, look up ISO fits |
| `sculta-print` | Check and prepare models for 3D printing |
| `sculta-fem` | Stress and bending analysis |
| `sculta-sheet` | Sheet metal bends and flat patterns |

Plinth adds its own tools on top:

| Plinth tool | What it does |
|---|---|
| `save_project`, `list_projects`, `open_project` | Save a model and continue it in another chat |
| `show_3d` | Show the model in 3D, in the chat or from a link |
| `list_files`, `file_link` | Find files and get download links |
| `trash` | Move a file or project to the trash, or bring it back |
| `render_photo` (optional) | Make a realistic photo of a model, with [Jolteon](https://github.com/wrong-nebula/jolteon) |
| `make_label` (optional) | Design a label, sticker or sign, with [Clipen](https://github.com/wrong-nebula/clipen) |
| `animate_model` (optional) | Make a model move, or a figure walk, with [BoneDry](https://github.com/wrong-nebula/bonedry) |
| `make_scene` (optional) | Make a tree, rock or landscape, with [Rootcause](https://github.com/wrong-nebula/rootcause) |

## 🚀 Quick Start

### Prerequisites

- Debian or Ubuntu with systemd, and root access. Tested on Debian 13 and Ubuntu 24.04
- A 64-bit Intel, AMD or ARM processor. ARM is tested on Ubuntu 24.04
- A VM you don't share with people you don't trust
- An HTTPS address that reaches the VM
- No GPU

| Size | Good for |
|---|---|
| 1 CPU, 2 GB memory, 20 GB disk | One person. A Sculta build takes 5 to 10 minutes |
| 2 CPUs, 4 GB memory, 20 GB disk | A few people, or faster updates |

Running it is light: 40 chats with small models used under 100 MB of memory in our test. Building Sculta is the heavy part, at about 1.6 GB, so the installer adds temporary swap on small machines.

### 🪄 Let Your AI Install It on Zipbox

The easiest way to get started. Your AI creates the VM, installs Plinth and sets up the HTTPS address for you. The steps below use Claude. Any app connected to Zipbox's remote MCP address can use the same prompt.

1.  **Create a [Zipbox](https://zipbox.ai/r/idham-z6d8) account**: new to Zipbox? [Sign up with our invite link](https://zipbox.ai/r/idham-z6d8) to get free credits.

    > **Disclosure**: The Zipbox links in this step are invite links. We may earn Zipbox credit if you sign up through them. You don't have to use them: you can go to [zipbox.ai](https://zipbox.ai) directly, and Plinth works the same on any supported VM.

2.  **Connect Zipbox to Claude**: open [Connectors](https://claude.ai/customize/connectors), choose **Add**, then **Add custom connector**, and enter `https://mcp.zipbox.ai`. Sign in to Zipbox when asked. In Claude Code, run:

    ```bash
    claude mcp add --transport http zipbox https://mcp.zipbox.ai
    ```

3.  **Paste this prompt** into a new chat, as it is. There's nothing to fill in: the AI replaces words such as `PREVIEW_URL` with your real address.

    ```text
    Deploy Plinth (https://github.com/idhamsy/plinth) on a new Zipbox box, using the Zipbox tools. Plinth runs Sculta's 3D modeling tools as a remote MCP server.

    1. Check my existing boxes first. Don't change, resize or delete any of them.
    2. Ask me three questions before you start. First: "Do you want to export Blender files (.blend) or FBX? That needs Blender, which adds about 1 GB. Everything else, including GLB, STEP, STL, 3MF and previews, works without it. If you're not sure, say no. You can add it later." Second: "Do you want any of these extras: product photos, a label maker, moving models, or nature scenes? They're small and add a few minutes to the install. You can add them later." Third: "Do you also want a secret connector address? It adds a random part, so nobody else can find the sign-in page. It works with Claude and ChatGPT, and you can switch it off later. If you're not sure, say no." Wait for my answers. Add --with-blender, --with-photos, --with-labels, --with-animation, --with-nature and --secret-address to the install command in step 5 for the ones I want.
    3. Create a new public box with tier "xs" (1 CPU, 2 GB). Its name is part of the public address, so make it random: 10 lowercase letters and digits, starting with a letter, with no words such as plinth, sculta or mcp. Tell me the name, so I can find the box later, and the hourly price it reports.
    4. Create a preview link for port 8090 with another random label of the same kind. Keep the URL it returns: below, PREVIEW_URL means that real address, and BOX_NAME means the box's name. Never show me those two words; always write the real values. The URL won't answer until the install is done.
    5. Start this as a background command, with the URL from step 4 in place of PREVIEW_URL:
       apt-get update && apt-get install -y git && git clone https://github.com/idhamsy/plinth /opt/plinth-src && cd /opt/plinth-src && ./install.sh --url PREVIEW_URL
    6. Follow its output until it ends. It compiles Sculta, so expect 10 minutes or more with quiet stretches. Don't start it twice. If it fails, show me the error and stop.
    7. Check that PREVIEW_URL/health answers {"ok":true}, that PREVIEW_URL/mcp answers 401 without a token (404 if I asked for a secret address), and that the services plinth-mcp and plinth-gateway are active.
    8. Never read, print or run anything that shows /etc/plinth/token or /etc/plinth/address. I get those myself.
    9. End your reply with the steps below, all of them, with PREVIEW_URL and BOX_NAME replaced by the real ones. Put each command in its own code box. Don't shorten them or replace them with a link.

       Finish setting up. Keep what these commands show to yourself, and don't paste it into a chat.

       Step 1. In the Zipbox dashboard, open the box BOX_NAME and then its terminal.

       Step 2. Get your connector address.
       Write only one of the next two versions of step 2, and not these notes about which is which.
       Version A, if I asked for a secret address: "Run this command in the terminal. It prints one long address. Copy all of it: that is what you add to your AI app." Then the command:
       echo "PREVIEW_URL/mcp/$(cat /etc/plinth/address)"
       Version B, if I didn't: "Copy this address, which you'll add to your AI app:" Then, in its own code box:
       PREVIEW_URL/mcp

       Step 3. Get your token (your password for this server):
       cat /etc/plinth/token

       Step 4. In Claude, open Settings, then Connectors, add a custom connector, paste the address from step 2, choose OAuth, and paste the token on the page that opens. For ChatGPT and other apps, see "Connect Your AI App" at https://github.com/idhamsy/plinth

       Step 5. Start a new chat and ask: "List my saved projects." An empty list means it works.
    ```

4.  **Follow the steps your AI shows at the end.** You'll run one or two commands in the box's terminal to get your connector address and your token, then add them to your AI app. The same steps are under [Connect Your AI App](#-connect-your-ai-app).

    With a **secret address**, your connector address is the long line printed by this command, not the shorter one your AI knows:

    ```bash
    echo "https://YOUR-BOX-ADDRESS/mcp/$(cat /etc/plinth/address)"
    ```

    And your token:

    ```bash
    cat /etc/plinth/token
    ```

> **Note**: A running box costs money until you pause or delete it, and pausing takes the connector offline. Want weekly updates? Add `--auto-update` to the install command in the prompt.

**To update later**, paste this:

```text
On my Zipbox box that runs Plinth (if you can't tell which one, ask me), run `old=$(cat /opt/plinth/current/VERSION); plinth-update; echo "was $old, now $(cat /opt/plinth/current/VERSION)"` as a background command and follow it until it ends. It can take 10 minutes or more, and it clears open Sculta scenes. Then tell me the old and new Sculta versions. If it fails, show me the error and check that plinth-mcp is still active.
```

**To add the extras later**, paste this. It also updates Plinth itself, and keeps your address, token, files and projects:

```text
On my Zipbox box that runs Plinth (if you can't tell which one, ask me), update Plinth and add product photos, labels, moving models and nature scenes. Run this as a background command and follow it until it ends: cd /opt/plinth-src && git pull && ./install.sh --with-photos --with-labels --with-animation --with-nature. It can take a few minutes, or 10 or more if Sculta also has a new version, and it clears open Sculta scenes. Don't print the token. If it fails, show me the error and stop. Then check that plinth-mcp and plinth-gateway are active, and remind me to reconnect the connector and start a new chat so the new tools show up.
```

### 📦 Install It Yourself

> **Do you need `sudo`?** On Zipbox, no: you're already the admin user, and `sudo` isn't installed. Leave it out of every command on this page. On other VMs, use it unless you log in as `root`.

1.  **Download Plinth**:

    ```bash
    git clone https://github.com/idhamsy/plinth
    cd plinth
    ```

2.  **Choose your extras.** All are optional, and you can add them later.

    | Extra | Add this | Size |
    |---|---|---|
    | Product photos of your models | `--with-photos` | Small, adds a few minutes |
    | Labels, stickers and signs | `--with-labels` | Small, adds a few minutes |
    | Moving models and walking figures | `--with-animation` | Small, adds a few minutes |
    | Trees, rocks and landscapes | `--with-nature` | Small, adds a few minutes |
    | `.blend` and `.fbx` export | `--with-blender` | About 1 GB |

    **Not sure about Blender?** Skip it. Everything else, including GLB, STEP, STL, 3MF and previews, works without it.

3.  **Run the installer** with the address you'll use.

    Basic install:

    ```bash
    sudo ./install.sh --url https://sculta.example.com
    ```

    With product photos and labels:

    ```bash
    sudo ./install.sh --url https://sculta.example.com --with-photos --with-labels
    ```

    With everything:

    ```bash
    sudo ./install.sh --url https://sculta.example.com --with-photos --with-labels --with-animation --with-nature --with-blender
    ```

    **Want a secret address?** Add `--secret-address` to your command. It adds a random part to the connector address, so nobody else can find the sign-in page. Works with Claude and ChatGPT. [More](#-hide-your-server)

4.  **Forward HTTPS** to port 8090 on the VM itself:

    -   **On [Zipbox](https://zipbox.ai)**: create a preview of port 8090. For a box called `my-box` and the label `k7q2x9`, the address to pass to `--url` is `https://k7q2x9--my-box.zbox.sh`. Random names are harder to find than `mcp` or `plinth`.
    -   **On any other VM**: point a domain at it and use a proxy such as [Caddy](https://caddyserver.com), which gets the certificate for you. This is the whole Caddyfile:

        ```
        sculta.example.com {
        	reverse_proxy 127.0.0.1:8090
        }
        ```

5.  **Get your connector address.** Normally it's your address with `/mcp` at the end. If you used `--secret-address`, it has a random ending too. Show the whole address with this, using your own domain:

    ```bash
    echo "https://sculta.example.com/mcp/$(cat /etc/plinth/address)"        # on Zipbox, or as root
    echo "https://sculta.example.com/mcp/$(sudo cat /etc/plinth/address)"   # on other VMs
    ```

6.  **Show your token**, and treat it like a password:

    ```bash
    cat /etc/plinth/token        # on Zipbox, or as root
    sudo cat /etc/plinth/token   # on other VMs
    ```

### 🤖 Connect Your AI App

Every app needs the same two things: your connector address and your token.

-   **Address**: yours with `/mcp` at the end, such as `https://sculta.example.com/mcp`. With a [secret address](#-hide-your-server), use the whole longer one, such as `https://sculta.example.com/mcp/3f9c1a7e5b2d4c8a9e0f1b2c`, wherever this page says `/mcp`.
-   **Token**: run `cat /etc/plinth/token` on your server (`sudo` in front if you aren't root). On Zipbox, use the box's terminal in the dashboard.

#### Claude (Web, Desktop, iPhone and Android)

1.  In Claude on the web or desktop, open [Connectors](https://claude.ai/customize/connectors) and choose **Add**, then **Add custom connector**.
2.  Enter your address with `/mcp` at the end, such as `https://sculta.example.com/mcp`.
3.  Choose **API key**, paste the token, and send it as `Authorization` or `X-API-Key`. Or choose **OAuth**, and paste the token on the page that opens.
4.  **On your phone**, open the Claude app with the same account. The connector is already there.

#### ChatGPT (Web)

1.  Open [ChatGPT Plugins](https://chatgpt.com/plugins) on the web. Select the plus button, then **Add custom MCP server**. Your plan or workspace may limit this.
2.  Under **Connection**, enter your address with `/mcp` at the end. If ChatGPT says it "couldn't discover OAuth settings", check this ending first.
3.  Choose **OAuth**. ChatGPT can't use the token directly, so this opens Plinth's sign-in page.
4.  Create the plugin and install it. Paste your token on the sign-in page when it opens.
5.  In a chat, type `@` and pick the plugin.

#### Claude Code

```bash
claude mcp add --transport http sculta https://sculta.example.com/mcp --header "Authorization: Bearer YOUR_TOKEN"
```

#### Codex

Put the token in an environment variable named `PLINTH_TOKEN`, then add this to `~/.codex/config.toml`:

```toml
[mcp_servers.sculta]
url = "https://sculta.example.com/mcp"
bearer_token_env_var = "PLINTH_TOKEN"
```

#### Cursor

Add this to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "sculta": {
      "url": "https://sculta.example.com/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

#### VS Code

Run **MCP: Open User Configuration** and add:

```json
{
  "servers": {
    "sculta": {
      "type": "http",
      "url": "https://sculta.example.com/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

#### Any Other App

It works if the app supports **remote MCP over Streamable HTTP** and can do one of these:

-   Send a header: `Authorization: Bearer YOUR_TOKEN` or `X-API-Key: YOUR_TOKEN`
-   Sign in with **OAuth**. Apps register themselves, so leave client ID and secret empty

That's it! Now ask:

> *"Use Sculta to make an 80 × 50 × 6 mm plate with four 5.5 mm corner holes. Show me a preview and give me the STEP file."*

### 👀 See It in 3D

> *"Show me the bracket in 3D."*

-   **In the chat**, if your app supports [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps). Tested in Claude. ChatGPT supports the same standard, but we haven't tried it there yet.
-   **From a link**, in any browser, also on a phone. Nothing to install. The link works for up to 24 hours, and anyone who has it can see that model.
-   **In your room (AR)**, from the link, on phones and tablets that support it. The model appears at its real size. Tested on iPhone, not yet on Android.
-   **To keep**: download GLB, STL, 3MF, STEP or USDZ from the same page. STEP is left out for very detailed models.

The view is a snapshot. After changing the model, ask to see it again.

### 📸 Make Product Photos

Needs `--with-photos` when installing.

> *"Make a product photo of this bottle on a green background."*

-   **You get a quick preview first.** It's small and a little grainy, so you can change the background, angle or light.
-   **Then ask for full quality** (1080 × 1350 pixels by default). It's made in the background. You get a link straight away, and that page shows the photo when it's ready.
-   **Glass, liquids and labels are handled for you.** They need to be separate parts of the model, so use the model in your chat or a GLB file.
-   **Good for** mockups, shops and social posts. Some fine grain can remain in clear parts.

### 🏷️ Design Labels and Stickers

Needs `--with-labels` when installing.

> *"Make a 60 × 40 mm label that says Lavender Soap, 100 g, in purple."*

-   **You get three files at real size**: PDF for a print shop, SVG for editing or vinyl, and DXF for laser cutting.
-   **Text is fitted for you** and turned into shapes, so nobody needs the font.
-   **The built-in font covers Latin letters**, with accents. You can upload your own `.ttf` font, but Clipen leaves out some letters in many fonts, so compare the preview with your text.
-   **Check a test piece first**, before printing or cutting many.

### 🎬 Make Things Move

Needs `--with-animation` when installing.

> *"Make the lid of this box open and close, together with its knob."*

-   **Your model keeps its colours.** It can turn around, and named parts can spin, swing or slide. Parts must be separate in the model.
-   **Walking figures** are simple mannequins, useful for planning scenes and testing games, not finished characters.
-   **You get an animated GLB and a link** where it plays, with a pause button. For walking figures and custom scripts, ask for Unity, Unreal or Godot and you also get a file for it.
-   **No MP4 or FBX.** We haven't opened the files in the game engines themselves, so try one before relying on it.

### 🌳 Make Nature Scenes

Needs `--with-nature` when installing.

> *"Make an autumn Japanese maple for my game."*

-   **Trees** of over a hundred species, **rocks**, and small **landscapes** from rainforest to tundra.
-   **The same seed gives the same result.** Change it for a different one.
-   **You get a GLB file**, a preview picture and a 3D link.

### 💾 Save a Project and Continue Later

An exported file is like a printed photo: you can use it, but the steps that made it are gone. A saved project keeps those steps, so the model stays easy to change.

> *"Save this as Wall bracket."*

Weeks later, in any chat or app connected to the same Plinth:

> *"Open Wall bracket and make it 10 mm wider."*

-   **Saving checks itself.** Plinth rebuilds the model from its steps and compares the exact shapes and colours before saving.
-   **Older versions are kept.** Saving again under the same name adds a version. The last 20 stay.
-   **Files you uploaded and used** in a model must stay in the work folder for the project to open.

### 📤 Use Your Own Files

Upload a file, then refer to it by name:

```bash
curl -T part.step -H "X-API-Key: YOUR_TOKEN" https://sculta.example.com/files/part.step
```

### 🔧 Installer Options

| Option | What it does |
|---|---|
| `--url URL` | The public address, without `/mcp`. Must start with `https://`. Needed the first time |
| `--ref main` | Follows Sculta's newest code instead of its releases. Also takes a version, such as `v0.6.0` |
| `--auto-update` | Checks for updates weekly. `--no-auto-update` turns that off |
| `--with-blender` | Also installs Blender, about 1 GB. Only needed for `.blend` and `.fbx` export |
| `--with-photos` | Also builds Jolteon and adds `render_photo`. `--no-photos` removes the tool |
| `--with-labels` | Also builds Clipen and adds `make_label`. `--no-labels` removes the tool |
| `--with-animation` | Also builds BoneDry and adds `animate_model`. `--no-animation` removes the tool |
| `--with-nature` | Also builds Rootcause and adds `make_scene`. `--no-nature` removes the tool |
| `--secret-address` | Adds a random part to the connector address. `--no-secret-address` removes it. [More](#-hide-your-server) |
| `--port PORT` | Changes the local port from 8090 |

To change a setting later, or to add Blender, photos or labels, run the installer again.

## 🔄 Updating

```bash
sudo plinth-update          # the version you chose at install (the latest release by default)
sudo plinth-update v0.6.0   # a specific version, also to go back
```

-   **Open scenes are cleared**, because updating restarts Sculta. Exported files stay.
-   **New tools** that Sculta adds to its existing servers appear by themselves.
-   **New servers** need one line each in [`app/servers.json`](app/servers.json).
-   **To update Plinth itself**, run `git pull` and then `sudo ./install.sh` in your Plinth folder. It remembers your address, and your photo and label choices.
-   **To add photos or labels later**, do the same with `sudo ./install.sh --with-photos --with-labels`. Then reconnect your AI app.
-   **New tools don't show up in your AI app?** Most apps remember the tool list. Refresh the plugin in ChatGPT, or disconnect and reconnect the connector in Claude, then start a new chat.

## 💡 Good to Know

-   **Scenes are temporary.** They clear after 30 idle minutes or a restart, and only the 40 most recent chats keep theirs. Save a project or export what you want to keep.
-   **Exported files and projects are never deleted for you.** They're in `/srv/plinth/work`, with projects in `.projects`. Trashed items move to `.trash` and still take up space until you delete that folder yourself.
-   **Everyone with the token shares that folder,** including saved projects. Use one install per person or team you don't want to share files with.
-   **A download link works for anyone who has it** until it expires.
-   **Very detailed models are hard on STEP.** A million faces made a 1.4 GB file and needed all the memory of a 2 GB machine. Use GLB, STL or 3MF for those.
-   **Sculta limits imports** to 200,000 triangles and 32 MB per mesh, whatever the size of your VM.
-   **Photos take time without a GPU.** On 1 CPU, a glass bottle took 12 seconds as a preview and 3 minutes in full. Detailed models take longer. Full photos are made one at a time. Files can be up to 50 MB.
-   **Photo previews are deleted after 24 hours.** Full photos and labels stay in the work folder.
-   **FBX** isn't available through MCP. On the VM, install with `--with-blender`, then run `cd /srv/plinth/work && runuser -u plinth -- sculta convert part.glb -o part.fbx` as root.
-   **`sheet_fold`** ignores its `out` option in Sculta 0.6.0, so it saves no file.

## 🛠️ How It Works

```
Your AI app ─ HTTPS ─> your proxy ──> gateway.mjs ─────────> mcp.mjs ───────> Sculta's MCP servers
                                      token, sign-in, files  one tool list,
                                                             one scene per chat
```

-   **[Sculta](https://github.com/wrong-nebula/sculta)**: The 3D modeling engine and its MCP servers
-   **Node.js**: Runs the gateway, the sign-in page and the MCP server that keeps each chat's scene
-   **systemd**: Starts everything on boot and keeps it contained
-   **Blender** (optional): `.blend` and `.fbx` export
-   **Jolteon and Clipen** (optional): photos and labels, each at a fixed version listed in [`app/extras.json`](app/extras.json). They change only when you update Plinth itself

## 🔐 Security

-   **From the internet**, people can reach only the sign-in page, and working download and 3D links, without your token.
-   **The AI can use only the work folder.** The tools refuse every other path.
-   **BoneDry and Rootcause run in an empty folder of their own,** deleted after each job, and their scripts can't point outside it.
-   **Jolteon and Clipen can't be limited to a folder by themselves,** so Plinth does it. It picks where they save, refuses scripts that point outside the work folder, and gives Jolteon a cleaned copy of each model. They also run with memory and time limits.
-   **The services have no root rights and no internet access.** They can write only to the work folder and their own temporary files.
-   **New Sculta versions are built and tested in throwaway sandboxes** that can't see your token or files. Once a version is installed, it can read and change the files in the work folder, because that's its job. Automatic updates mean trusting new Sculta releases without checking them yourself.
-   **Behind a proxy?** If `HTTPS_PROXY` is set when you install or update, the build sandbox gets that address too, because it has to download Sculta's source and Rust. If it contains a password, the code being built could read it, so use a proxy address without one.
-   **Each signed-in app has its own open models.** Apps that connect with the token itself count as one. Saved projects and files are shared by everyone.
-   **An app that signed in stays connected** until it goes unused for 90 days or you change the token. You can't sign out just one app.

To change the token, delete it and run the installer again:

```bash
sudo rm /etc/plinth/token && sudo ./install.sh
```

This also signs out every app that used the sign-in page.

> **Note**: Anyone with the token can use your server and its files. Don't post it in chats or commit it to a repo.

### 🕶️ Hide Your Server

Pages you can see without a token don't name Plinth or Sculta. To go further, add a random part to your connector address:

```bash
sudo ./install.sh --secret-address
```

The new address looks like `https://sculta.example.com/mcp/3f9c1a7e5b2d4c8a9e0f1b2c`. The installer doesn't print the secret part, so it stays out of logs and AI chats. Show it with:

```bash
sudo cat /etc/plinth/address
```

**Add the new address to your AI apps**, because the old one stops working.

-   **Without that part there is nothing to find**: no sign-in page, no sign-in details, just "not found".
-   **Download, 3D and photo links keep working** and don't contain the secret part.
-   **Tested sign-in** with Claude and ChatGPT. In other apps, try it and switch it off if sign-in fails.
-   **It is not a replacement for the token**, which you still need. It only makes your server harder to find and recognise. Someone who knows Plinth's code could still recognise it from other details.
-   **Your domain name shows too.** Choose one that doesn't say what runs there.
-   `--no-secret-address` goes back to the plain address.

## 🐛 Troubleshooting and Issues

If something goes wrong, look at the logs:

```bash
sudo journalctl -u plinth-gateway -u plinth-mcp
```

Found a bug or have an idea? **Go to [GitHub Issues](https://github.com/idhamsy/plinth/issues)**. For problems with the modeling itself, use [Sculta's issues](https://github.com/wrong-nebula/sculta/issues).

## 🤝 Contributing

Contributions are welcome!

1.  Fork the repository
2.  Create a feature branch (`git checkout -b feature/amazing-feature`)
3.  Commit your changes (`git commit -m 'Add amazing feature'`)
4.  Push to the branch (`git push origin feature/amazing-feature`)
5.  Open a Pull Request

## 🌟 Support the Project

If you find Plinth useful, please consider:

-   ⭐ Starring the repository
-   🐛 Reporting bugs and requesting features
-   💻 Submitting pull requests
-   📢 Sharing with others

## 🙏 Credits

-   **[Sculta](https://github.com/wrong-nebula/sculta)** (MIT) does all the 3D work. Plinth is only the base it stands on.
-   **[Jolteon](https://github.com/wrong-nebula/jolteon)** (MIT) makes the photos and **[Clipen](https://github.com/wrong-nebula/clipen)** (MIT or Apache 2.0) the labels. All by Sculta's author, as are **[BoneDry](https://github.com/wrong-nebula/bonedry)** (MIT) for movement and **[Rootcause](https://github.com/wrong-nebula/rootcause)** (MIT) for nature.
-   **[Barlow](https://github.com/jpt/barlow)** (SIL Open Font License) is the label font. A slightly changed copy is in [`app/fonts`](app/fonts).
-   **[supergateway](https://github.com/supercorp-ai/supergateway)** (MIT) connected Sculta to the web in Plinth's first version. Plinth now uses its own bridge, [`app/mcp.mjs`](app/mcp.mjs), which keeps one scene per chat.
-   **[three.js](https://threejs.org)** (MIT) draws the 3D view. A copy is included in [`app/viewer`](app/viewer), so the page loads nothing from other sites.

Plinth's server runs on Node.js alone, with no other packages. The installer also downloads Rust to build Sculta (and Jolteon and Clipen, if you choose them), and the [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk) to test each update.

## 📄 License

[MIT](LICENSE). Sculta is a separate project with its own MIT license.

## 🔗 Links

-   **GitHub**: [Repository](https://github.com/idhamsy/plinth)
-   **Issues**: [Report a Bug](https://github.com/idhamsy/plinth/issues)
-   **Sculta**: [wrong-nebula/sculta](https://github.com/wrong-nebula/sculta)

---

**Built with ❤️ for makers who design with AI**
