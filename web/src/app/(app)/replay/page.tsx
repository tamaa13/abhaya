import type { Metadata } from "next";
import { ReplayView } from "@/components/replay/ReplayView";

export const metadata: Metadata = { title: "Replay: 10 Oct 2025" };

export default function ReplayPage() {
  return <ReplayView />;
}
