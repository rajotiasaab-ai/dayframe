import "@fontsource-variable/dm-sans"
import "@fontsource/fredoka/latin-600.css"
import "./globals.css"
import "./social.css"

export const metadata = {
  title: "SocialFlow — Automated Video Publishing Platform",
  description: "Monitor Google Drive videos, manage your publishing queue, and schedule posts to Facebook Pages and YouTube Channels.",
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
