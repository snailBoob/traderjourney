import { handler } from "@/server/api";
import { journalView } from "@/server/journal-view";

export const GET = handler((request: Request) => journalView(request));
