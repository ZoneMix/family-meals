import { servePhoto } from "@/lib/photos";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  return servePhoto(request, (await params).id);
}
