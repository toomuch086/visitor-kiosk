# Pilot guide: try Visitor Kiosk on your own devices

This sets up a small test with one laptop as the server, a tablet as the reception kiosk, and phones as door scanners. Everything stays on your Wi-Fi. Allow about 30 minutes.

| Device | Role | Opens |
|---|---|---|
| Laptop 1 | Runs the server and the dashboard | `https://<laptop-ip>:8443` |
| Tablet | Reception kiosk | `https://<laptop-ip>:8443/kiosk` |
| Phone 1 and 2 | Door scanners | `https://<laptop-ip>:8443/scan` |
| Laptop 2 | A second dashboard (reception or security desk) | `https://<laptop-ip>:8443` |

All devices must be on the **same Wi-Fi**. Guest Wi-Fi networks often block devices from reaching each other, so use the main network.

## 1. Start the server on laptop 1

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows or Mac) and start it. On Linux, install Docker Engine.
2. Download this repository (Code > Download ZIP, or `git clone`) and open a terminal in its folder.
3. Find the laptop's Wi-Fi address:
   - Windows: `ipconfig`, look for **IPv4 Address** under your Wi-Fi adapter (for example `192.168.1.20`).
   - Mac: System Settings > Wi-Fi > Details > **IP address**, or `ipconfig getifaddr en0`.
   - Or, with Node.js installed: `npm run lan-address`.
4. Copy the settings file and edit it:
   ```bash
   cp .env.example .env      # Windows PowerShell: copy .env.example .env
   ```
   Set `DB_PASSWORD` and `JWT_SECRET` to long random text, choose an `ADMIN_PASSWORD`, set `LAN_HOSTS` to the address from step 3, and set `TZ` to your timezone (for example `Africa/Lagos`).
5. Start it:
   ```bash
   docker compose up -d --build
   ```
   The first build takes a few minutes. `docker compose logs -f app` shows the server log; look for **Visitor Kiosk is ready**.
6. Let the other devices in: when Windows asks whether Docker may use the network, allow **Private networks**. On a Mac, allow incoming connections if asked.

Tip: give the laptop a fixed address in your router (a "DHCP reservation") so the address does not change between days. If it does change, update `LAN_HOSTS` and run `docker compose up -d` again; the certificate is re-issued automatically and devices that installed the certificate in step 2 keep working.

## 2. Trust the certificate on each device (recommended)

The server makes its own HTTPS certificate. Browsers show a warning until each device trusts it. You can tap through the warning ("Advanced" > "Proceed") and everything works, but the warning returns now and then and some phones are stricter about the camera. Installing the certificate once per device removes it.

Download it from **`http://<laptop-ip>:8080/ca.crt`** (note: `http`, port `8080`).

- **iPhone / iPad:** open the link in Safari > Allow > Settings > **Profile Downloaded** > Install. Then Settings > General > About > **Certificate Trust Settings** > turn on **Visitor Kiosk Local CA**.
- **Android:** download the file, then Settings > Security > More security settings > Encryption & credentials > **Install a certificate** > **CA certificate** and pick the file. (Menu names vary by brand; search Settings for "CA certificate".)
- **Windows:** double-click the file > Install Certificate > Current User > Place all certificates in > **Trusted Root Certification Authorities**. Restart the browser.
- **Mac:** double-click the file to add it to Keychain Access, open it, expand **Trust** and set **When using this certificate** to **Always Trust**.

Only install this certificate on your own devices, and remove it when the pilot ends.

## 3. First sign-in and setup (laptop 1)

1. Open `https://<laptop-ip>:8443` and sign in as `admin` with your `ADMIN_PASSWORD`.
2. **Hosts:** add the people visitors come to see, or **Paste a list** from a spreadsheet (Name, Department, Email, Phone).
3. **Staff:** add a **Door** account for each phone (for example `door1`, `door2`).
4. **Settings:** set your site name, welcome message, badge hours and privacy notice.

Want sample data instead? Run `docker compose exec app node server/dist/seed-demo.js`. It adds six sample hosts and a door account `guard` / `door-guard-1234` (change that password on the Staff page before real use).

## 4. Set up the tablet as the kiosk

1. On laptop 1, go to **Kiosks**, name it (for example "Lobby tablet") and press **Get code**.
2. On the tablet, open `https://<laptop-ip>:8443/kiosk` and type the 6-digit code (valid for 15 minutes).
3. Allow the camera when asked.
4. Keep it on screen:
   - **iPad:** Settings > Accessibility > **Guided Access** on, then open the kiosk page and triple-click the side/home button to lock the iPad to it. Settings > Display > Auto-Lock: Never.
   - **Android:** Settings > Security > **App pinning** (or "Pin windows"), then pin the browser. Use Chrome's "Add to Home screen" to open it full screen. Developer options > Stay awake while charging.
   - Keep the tablet on its charger.

The kiosk returns to the welcome screen after a minute without a touch.

## 5. Set up the door phones

1. On each phone, open `https://<laptop-ip>:8443/scan` and sign in with a door account.
2. Allow the camera. Add the page to the home screen so it opens full screen.
3. Sign-ins last 12 hours (`SESSION_HOURS` in `.env`; up to 720 for a month).

## 6. Run a test visit

1. **Tablet:** tap **I'm visiting**, enter a name, choose a host, take a photo, agree, and **Get my badge**.
2. **Your phone (as the visitor):** point the normal camera app at the QR code on the tablet and open the link. That's your badge.
3. **Door phone:** scan the badge on the visitor's phone (or on the tablet screen). Compare the photo and tap **Check in**. The phone flashes green and buzzes.
4. **Laptop:** the visitor appears under **On site** immediately.
5. **Leaving:** scan the same badge at the door and tap **Check out**, or tap **I'm leaving** on the tablet and hold the badge up to its camera.

Also try: a badge that is scanned twice, cancelling a visit then scanning it (refused), **Pre-register a visitor** from the dashboard and sending them the link, **Print roll call**, and the **Find** tab on the door phone.

## Troubleshooting

| Problem | Fix |
|---|---|
| Other devices can't open the page | Same Wi-Fi (not guest)? Laptop firewall allowing ports 8443 and 8080? Try `http://<laptop-ip>:8080/api/health` from the phone. |
| "Your connection is not private" | Install the certificate (step 2), or tap Advanced > Proceed. Make sure `LAN_HOSTS` has the address you typed. |
| Camera doesn't start | The address must start with `https://`. Allow the camera in the browser's site settings. Close other apps using the camera. |
| QR won't scan | Turn up the screen brightness on the phone showing the badge, and hold it 15 to 25 cm from the camera. Use **Find** as a fallback. |
| Tablet says "not set up as a kiosk" | It was switched off on the Kiosks page, or its browser data was cleared. Make a new code and pair it again. |
| Forgot the admin password | `docker compose exec db psql -U kiosk -c "DELETE FROM users WHERE username='admin'"`, then `docker compose restart app` creates it again from `.env`. |

## Day to day

- Stop: `docker compose down` (data is kept). Start: `docker compose up -d`.
- Back up: `docker compose exec db pg_dump -U kiosk kiosk > backup-$(date +%F).sql`
- Update: `git pull && docker compose up -d --build`. Database changes apply automatically.

## After the pilot

For permanent use: run the server on an always-on machine (a small PC or a server, not a laptop that sleeps), give it a fixed address, schedule backups, and consider a proper domain name with a real certificate. You can also put it behind your own reverse proxy: set `HTTPS=off` and proxy to port 8080.
