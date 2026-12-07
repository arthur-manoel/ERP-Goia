import { cancelamentosHandler } from "@/modules/cancelamentos/router"
type Context = { params: Promise<{ id: string }> }
export const runtime = "nodejs"
export async function GET(request: Request, { params }: Context) {
  return cancelamentosHandler(request, "previaVenda", (await params).id)
}
export async function POST(request: Request, { params }: Context) {
  return cancelamentosHandler(request, "previaVenda", (await params).id)
}
