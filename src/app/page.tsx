import { App } from "@/components/app";
import { household } from "@/lib/household";

// The household comes from the settings the server runs with, not from the build.
export const dynamic = "force-dynamic";

export default function Page() {
  return <App household={household()} />;
}
