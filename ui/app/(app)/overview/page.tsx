import { redirect } from "next/navigation";

// The legacy Home used a fixed "default" workspace and independent revenue
// semantics. Keep old bookmarks on the authorized Mission Control read path.
export default function OverviewPage() {
  redirect("/");
}
