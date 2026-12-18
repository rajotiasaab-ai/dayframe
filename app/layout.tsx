import "@fontsource-variable/dm-sans"
import "@fontsource/fredoka/latin-600.css"
import "./globals.css"
import "./social.css"

export const metadata = {
  title: "Dayframe — Social video studio",
  description: "Create animated videos and plan your social posts.",
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
