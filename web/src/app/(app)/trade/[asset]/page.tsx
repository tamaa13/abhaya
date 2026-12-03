import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TradeView } from "@/components/trade/TradeView";
// DEV ONLY (webpro branch): ?pro=1 mounts Pro until web's TradeShell toggle does. Reverted before handoff.
import { ProTradeView } from "@/components/pro/ProTradeView";
import type { Asset } from "@/lib/engine/params";

const ASSETS: Record<string, Asset> = { sol: "SOL", btc: "BTC" };

export const generateStaticParams = () => Object.keys(ASSETS).map((asset) => ({ asset }));

export async function generateMetadata({ params }: { params: Promise<{ asset: string }> }): Promise<Metadata> {
  const a = ASSETS[(await params).asset];
  return { title: a ? `Trade ${a}` : "Trade" };
}

export default async function TradePage({ params, searchParams }: { params: Promise<{ asset: string }>; searchParams: Promise<{ pro?: string }> }) {
  const a = ASSETS[(await params).asset];
  if (!a) notFound();
  if ((await searchParams).pro === "1") return <ProTradeView key={a} asset={a} />;
  return <TradeView key={a} asset={a} />;
}
