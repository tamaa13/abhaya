import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TradeView } from "@/components/trade/TradeView";
import type { Asset } from "@/lib/engine/params";

const ASSETS: Record<string, Asset> = { sol: "SOL", btc: "BTC" };

export const generateStaticParams = () => Object.keys(ASSETS).map((asset) => ({ asset }));

export async function generateMetadata({ params }: { params: Promise<{ asset: string }> }): Promise<Metadata> {
  const a = ASSETS[(await params).asset];
  return { title: a ? `Trade ${a}` : "Trade" };
}

export default async function TradePage({ params }: { params: Promise<{ asset: string }> }) {
  const a = ASSETS[(await params).asset];
  if (!a) notFound();
  return <TradeView key={a} asset={a} />;
}
