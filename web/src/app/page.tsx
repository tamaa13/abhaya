import { redirect } from "next/navigation";

// (the landing and its hero film come once the hero concept is picked)
export default function Home() {
  redirect("/trade/sol");
}
