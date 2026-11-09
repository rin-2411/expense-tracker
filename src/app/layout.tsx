import type { Metadata } from 'next'
import '../index.css'
import '../App.css'

export const metadata: Metadata = {
  title: 'Cashflow | Business finance',
  description: 'Cash-flow management for small businesses.',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
