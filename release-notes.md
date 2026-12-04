## Beam Remote 1.10.3

**Streaming on and off.** The app's Home page is now mainly one big switch: Turn off streaming / Turn on streaming (also in the tray). Off disconnects everyone and nobody can sign in; pages that were connected wait and come back by themselves when you turn it on again.

**Restart or sleep your PC from anywhere.** New in the stream page's power menu:
- **Restart this PC.** The PC restarts, Beam Remote opens again by itself with remote access on, and the page reconnects on its own.
- **Sleep until…** Pick a time or 1, 2, 4 or 8 hours. The PC sleeps (or hibernates, using no power) and wakes itself at that time, ready to connect.

**Power & sign-in page.** Both only work if Windows doesn't stop at a sign-in screen, so the app now shows and changes those Windows settings for you: sign in by itself after a restart, don't ask for sign-in after waking, and let the PC wake itself up. Each change goes through Windows' own permission prompt, and your Windows password is only ever typed into Windows.

**Security fixes**
- Copies that say they had Beam Remote before it was paid for no longer become sellers by themselves: anyone could claim that. They now wait in the owner's Seller tab, with their PC name, until the owner allows them.
- Seller keys are only handed to the copy that really holds the license, and an allowed early copy can't be taken over by someone else.
- Through a tunnel other than Cloudflare, a visitor can no longer fake their address to get around wrong-password lockouts or the allowed-address list.
- The allowed-address list now matches a whole address exactly (10.0.0.1 no longer also allows 10.0.0.15). Prefixes like 192.168.1. and ranges like 192.168.1.0/24 work.

Install: download `Beam-Remote-Setup-1.10.3.exe` below, or let the app update itself.
