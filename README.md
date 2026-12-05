# INSIDER // Discord Voice Edition

บอร์ดเกม **Insider** ออนไลน์สำหรับเล่นผ่าน **Discord Voice** (ไร้จอกลาง — เล่นจาก Mobile, Tablet, PC ส่วนตัวของแต่ละคน) พัฒนาด้วย **Next.js (App Router)** + **Google Cloud Firestore (`insider-db`, Enterprise Native)** และออกแบบสำหรับโฮสต์บน **Vercel** พร้อม Auto-Deploy จาก **GitHub**

## สถาปัตยกรรมความปลอดภัย (Anti-Cheat)
* **`rooms/{roomCode}` (Public):** เก็บสถานะเกม, เวลานับถอยหลัง, สัญญาณ `ใช่ / ไม่ใช่ / ไม่รู้`, การยกมือขอถาม และผลโหวต — Client รับข้อมูลแบบ Real-time ผ่าน `onSnapshot` (ปิด `list` และ `write` จากฝั่ง Client)
* **`rooms/{roomCode}/secrets/current` (Server-Only):** เก็บคำลับ, บทบาท `insiderId`, `playerTokens`, และบัตรลงคะแนนลับ — ปิดสิทธิ์อ่าน/เขียนฝั่ง Client ทั้งหมด (`allow read, write: if false;`) และสื่อสารผ่าน Vercel API Routes (`/api/room/*`) ด้วย `firebase-admin` เท่านั้น

## การตั้งค่า Environment Variables (Local & Vercel)
ดูตัวอย่างใน `.env.example` แล้วตั้งค่า:
* `NEXT_PUBLIC_FIREBASE_*` — ค่าจาก Firebase Web App (`insider-web`, Project `insider-game-dc15`, Database `insider-db`)
* `FIREBASE_SERVICE_ACCOUNT_JSON` — Service Account Key JSON (บรรทัดเดียว) จาก **Firebase Console → Project Settings → Service accounts → Generate new private key**

> **สำคัญ:** ห้าม commit ไฟล์ `.env.local` หรือไฟล์ Service Account JSON ขึ้น GitHub เด็ดขาด

## การ Deploy บน Vercel + GitHub Auto-Deploy
1. Push โค้ดขึ้น GitHub Repository ของคุณ (`git push -u origin main`)
2. เข้า [vercel.com/new](https://vercel.com/new) → Import Repository จาก GitHub
3. ใส่ Environment Variables ทั้งชุด (รวมถึง `FIREBASE_SERVICE_ACCOUNT_JSON`)
4. กด **Deploy** — หลังจากนี้ทุกครั้งที่ `git push` ไปยัง branch `main` ระบบ Vercel จะ Build และ Deploy ใหม่อัตโนมัติทันที
