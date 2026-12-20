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
          background: "#1F1B1A",
          color: "#1C1917",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: 420,
            width: "100%",
            padding: 24,
            borderRadius: 2,
            background: "#F5F0E6",
            border: "2px solid #1C1917",
            textAlign: "center",
            boxShadow: "5px 5px 0 #D93829, 0 20px 44px rgba(0,0,0,0.48)",
          }}
        >
          <p
            style={{
              margin: "0 0 8px",
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: 1.5,
              color: "#D93829",
            }}
          >
            INSIDER • RECOVERY
          </p>
          <h1 style={{ margin: "0 0 10px", fontSize: 20, color: "#1C1917" }}>
            เกิดข้อผิดพลาดที่ไม่คาดคิด
          </h1>
          <p
            style={{
              margin: "0 0 20px",
              fontSize: 14,
              lineHeight: 1.6,
              color: "#6B6056",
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
                borderRadius: 2,
                border: "2px solid #1C1917",
                background: "#D93829",
                color: "#FFFFFF",
                fontWeight: 700,
                cursor: "pointer",
                boxShadow: "2px 2px 0 #1C1917",
              }}
            >
              รีเฟรชหน้าเว็บ
            </button>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                padding: "10px 18px",
                borderRadius: 2,
                border: "2px solid #1C1917",
                background: "transparent",
                color: "#1C1917",
                fontWeight: 700,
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
