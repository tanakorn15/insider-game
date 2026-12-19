"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

function isDeployOrChunkError(error: Error): boolean {
  const msg = `${error.name} ${error.message}`.toLowerCase();
  return (
    msg.includes("chunkloaderror") ||
    msg.includes("loading chunk") ||
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed")
  );
}

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const isChunkError = isDeployOrChunkError(error);

  useEffect(() => {
    console.error("AppError boundary caught:", error);
  }, [error]);

  return (
    <main className="tabletop-stage">
      <div className="table-overhead-lamp" aria-hidden="true" />
      <section className="lobby-table">
        <div className="lobby-playmat lobby-playmat--compact">
          <header className="lobby-header">
            <div>
              <span className="case-seal mono">
                {isChunkError ? "APP UPDATED" : "CONNECTION ERROR"}
              </span>
              <h1>
                {isChunkError
                  ? "มีเวอร์ชันใหม่ของเกมพร้อมใช้งาน"
                  : "เกิดข้อผิดพลาดในการโหลดหน้านี้"}
              </h1>
              <p className="lobby-sub">
                {isChunkError
                  ? "กดรีเฟรชหน้าเว็บเพื่อโหลดเวอร์ชันล่าสุด (ที่นั่งและห้องเดิมของคุณยังถูกบันทึกไว้)"
                  : "ลองรีเฟรชหรือลองใหม่อีกครั้ง หากยังพบปัญหาสามารถกลับหน้าหลักได้ครับ"}
              </p>
            </div>
          </header>
          <div className="lobby-bottom-pack" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="play-primary-btn"
              onClick={() => window.location.reload()}
            >
              <span>รีเฟรชหน้าเว็บ</span>
            </button>
            {!isChunkError && (
              <button
                type="button"
                className="chip-action"
                onClick={() => reset()}
              >
                ลองใหม่อีกครั้ง
              </button>
            )}
            <button
              type="button"
              className="chip-action"
              onClick={() => router.push("/")}
            >
              กลับหน้าหลัก
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
