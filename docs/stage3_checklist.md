# Stage 3 checklist (deadline 13 Dec 2026, 11:59 PM IST)

## Hardware (decides the round)
- [ ] ESP32 + MAX30102 + MLX90614 + OLED wired; serial monitor shows real readings
- [ ] Bluetooth: test with the nRF Connect phone app first, then the worker app (Chrome on Android or laptop, HTTPS or localhost)
- [ ] Compare against a shop oximeter and thermometer on 10+ volunteers; record the error honestly
- [ ] Enclosure printed and assembled; photos with ID badges

## Software
- [ ] `npm install`, `npm start`, create real accounts (admin from env, then register doctor and ASHA, approve)
- [ ] Deploy on HTTPS (Render + MongoDB Atlas) so the Stage 4 panel can open a link; set `JWT_SECRET`, `LEGACY_KEYS=off`
- [ ] Run `node tests/smoke_server.js` and `sh tests/run_all.sh` before every demo

## Submission
- [ ] Stage 3 deck on the official Stage 3 template, exported as PDF (replace the MotorGuard KiCad screenshot with SwasthLink's own schematic)
- [ ] Application ID VK26-IITI-HT-0235 on every slide
- [ ] Demo video under 2:30, public link (see `docs/demo_video_script.md`)
- [ ] Repo link, faculty mentor (email vishwakarma@makerbhavanfoundation.org to add one)
- [ ] Label any demo-data screenshot "demo data"
