import { Header } from "@/components/shared/header"
import { Footer } from "@/components/shared/footer"
import { WhatsAppButton } from "@/components/shared/whatsapp-button"

export default function ShopLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <>
      <Header />
      <main className="lcg-theme flex-1 bg-background text-foreground">{children}</main>
      <Footer />
      <WhatsAppButton />
    </>
  )
}
