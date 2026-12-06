import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background:
            "radial-gradient(circle at 50% 40%, #1A1214 0%, #0E0A0B 70%, #060405 100%)",
          borderRadius: "40px",
          border: "6px solid #D92B3A",
        }}
      >
        <svg width="128" height="128" viewBox="0 0 64 64" fill="none">
          <path
            d="M10 32 C18.5 18 45.5 18 54 32 C45.5 46 18.5 46 10 32 Z"
            fill="#D92B3A"
          />
          <circle cx="32" cy="32" r="9.5" fill="#0B0809" />
          <circle cx="32" cy="32" r="4.2" fill="#E62E3D" />
        </svg>
      </div>
    ),
    { ...size }
  );
}
