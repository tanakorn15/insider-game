"use client";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="th">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background: "#16090C",
          color: "#FAF6EE",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: 420,
            width: "100%",
            padding: 24,
            borderRadius: 16,
            background: "rgba(32, 14, 18, 0.96)",
            border: "1px solid rgba(217, 164, 65, 0.45)",
            textAlign: "center",
            boxShadow: "0 16px 40px rgba(0,0,0,0.55)",
          }}
        >
          <p
            style={{
              margin: "0 0 8px",
              fontSize: 12,
              letterSpacing: 1.5,
              color: "#D9A441",
            }}
          >
            INSIDER • RECOVERY
          </p>
          <h1 style={{ margin: "0 0 10px", fontSize: 20 }}>
            เกิดข้อผิดพลาดที่ไม่คาดคิด
          </h1>
          <p
            style={{
              margin: "0 0 20px",
              fontSize: 14,
              lineHeight: 1.5,
              color: "rgba(250, 246, 238, 0.78)",
            }}
          >
            กรุณากดรีเฟรชหน้าเว็บเพื่อเข้าสู่ระบบใหม่อีกครั้ง
            (ข้อมูลห้องล่าสุดของคุณยังถูกเก็บไว้)
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: "10px 18px",
                borderRadius: 999,
                border: "none",
                background: "#D9A441",
                color: "#16090C",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              รีเฟรชหน้าเว็บ
            </button>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                padding: "10px 18px",
                borderRadius: 999,
                border: "1px solid rgba(250,246,238,0.28)",
                background: "transparent",
                color: "#FAF6EE",
                cursor: "pointer",
              }}
            >
              ลองใหม่
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
