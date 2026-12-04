import { handler } from "@/server/api";
import { tradesView } from "@/server/trades-view";

export const GET = handler((request: Request) => tradesView(request));
