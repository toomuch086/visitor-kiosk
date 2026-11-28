# Visitor Kiosk

A visitor check-in system for a reception desk, built to run on your own network.

- **Kiosk (tablet at reception).** A visitor types their name and company, picks who they are visiting, takes a photo and gets a QR badge on screen. They can scan the badge with their phone to keep it, print it, or photograph the screen.
- **Door scanner (phones).** Security scans the badge, compares the photo with the person in front of them, and taps **Check in** or **Check out**. Expired, cancelled and unknown badges are refused. A **Find** tab looks visitors up by name if a badge won't scan.
- **Dashboard (laptop).** Who is on site right now, who signed in but hasn't come through the door, who is expected, a printable roll call for fire drills, visit history with CSV export, hosts, kiosks, staff accounts, privacy settings and an audit log. It updates live.

It is one Node.js server with PostgreSQL, packaged with Docker. The server makes its own HTTPS certificate on first start, because phones and tablets only allow the camera on HTTPS pages.

**To try it on your own devices, follow [PILOT.md](PILOT.md).**

## How a visit works

| Status | Meaning |
|---|---|
| Expected | Staff pre-registered the visitor and sent them a badge link |
| At reception | The visitor signed in at the kiosk and has a badge |
| On site | Security scanned them in at the door |
| Left | Scanned out at the door, or checked out at the kiosk |
| Cancelled | Staff cancelled the badge before they arrived |

A badge works for 12 hours by default (Settings). If re-entry is on, someone who popped out can be scanned back in on the same badge. A lost badge can be replaced from the visit's page; the old QR code stops working.

## Privacy

Visitors see a privacy notice and must agree before a badge is issued. Photos are deleted after 30 days and visit records after 365 days by default; both are in Settings, and clean-up runs hourly. An admin can erase a single visitor's record. Only a hash of each badge code is stored.

## Development

```bash
npm install
# PostgreSQL running locally, then:
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/kiosk JWT_SECRET=$(openssl rand -base64 48) ADMIN_PASSWORD=admin-pass-123
npm run dev:server          # API on https://localhost:8443 (and http://localhost:8080 for the certificate)
npm run dev:web             # web app on http://localhost:5173 (camera works on localhost)
npm run seed:demo -w server # sample hosts and a "guard" door account
npm test                    # needs TEST_DATABASE_URL or a local kiosk_test database
```

Pages: `/` dashboard, `/kiosk` reception tablet, `/scan` door phone, `/b/<code>` a visitor's badge.

## Limits of this version

- One server instance. Live updates use an in-memory channel.
- Hosts are not notified automatically when their visitor arrives. Host email and phone are stored so email or SMS can be added.
- Badges are shown on screen or printed on a normal printer; label printers are not integrated.
