import {
  ArrowLeftRight,
  BadgeDollarSign,
  BarChart3,
  Bookmark,
  BriefcaseBusiness,
  Building,
  ClipboardList,
  ClipboardPen,
  Factory,
  FileText,
  LayoutDashboard,
  ListOrdered,
  MapPin,
  Network,
  Package,
  PackageSearch,
  Palette,
  Receipt,
  Route,
  Ruler,
  ScrollText,
  Shapes,
  ShoppingCart,
  Tags,
  Truck,
  TrendingUp,
  UserCog,
  Wallet,
  Users,
  Warehouse,
  Workflow,
  type LucideIcon,
} from "lucide-react"

export type ItemNavegacao = {
  titulo: string
  href: string
  icone: LucideIcon
}

export type GrupoNavegacao = {
  titulo: string
  itens: ItemNavegacao[]
}

// Fonte única do menu lateral. Ao criar uma tela nova, adicione a rota aqui.
export const navegacao: GrupoNavegacao[] = [
  {
    titulo: "Geral",
    itens: [
      { titulo: "Dashboard", href: "/", icone: LayoutDashboard },
      { titulo: "Notificações", href: "/notificacoes", icone: Bookmark },
    ],
  },
  {
    titulo: "Cadastros",
    itens: [
      { titulo: "Clientes", href: "/cadastros/clientes", icone: Users },
      { titulo: "Fornecedores", href: "/cadastros/fornecedores", icone: Truck },
      {
        titulo: "Condições de fornecedores",
        href: "/cadastros/empresa-fornecedor",
        icone: Truck,
      },
      { titulo: "Categorias", href: "/cadastros/categorias", icone: Tags },
      { titulo: "Cores", href: "/cadastros/cores", icone: Palette },
      { titulo: "Tamanhos", href: "/cadastros/tamanhos", icone: Ruler },
      {
        titulo: "Tipos de produto",
        href: "/cadastros/tipos-produto",
        icone: Shapes,
      },
    ],
  },
  {
    titulo: "Produtos",
    itens: [
      { titulo: "Produtos", href: "/produtos", icone: Package },
      {
        titulo: "Fichas técnicas",
        href: "/produtos/fichas-tecnicas",
        icone: ClipboardList,
      },
    ],
  },
  {
    titulo: "Estoque",
    itens: [
      { titulo: "Insumos", href: "/estoque/insumos", icone: Package },
      { titulo: "Saldos", href: "/estoque", icone: Warehouse },
      {
        titulo: "Movimentação",
        href: "/estoque/movimentacoes",
        icone: ArrowLeftRight,
      },
      { titulo: "Kardex", href: "/estoque/kardex", icone: ListOrdered },
      { titulo: "Reservas", href: "/estoque/reservas", icone: Bookmark },
      { titulo: "Locais de estoque", href: "/estoque/locais", icone: MapPin },
    ],
  },
  {
    titulo: "Compras",
    itens: [
      {
        titulo: "Solicitações de compra",
        href: "/compras/requisicoes",
        icone: ClipboardPen,
      },
      {
        titulo: "Pedidos de compra",
        href: "/compras/pedidos",
        icone: FileText,
      },
      { titulo: "Compras", href: "/compras", icone: ShoppingCart },
      { titulo: "Notas fiscais", href: "/notas-fiscais", icone: Receipt },
    ],
  },
  {
    titulo: "Produção",
    itens: [
      {
        titulo: "Fluxos de produção",
        href: "/producao/fluxos",
        icone: Workflow,
      },
      {
        titulo: "Ordens de produção",
        href: "/producao/ordens",
        icone: Factory,
      },
      {
        titulo: "Apontamento de produção",
        href: "/producao/movimentacoes",
        icone: Route,
      },
      {
        titulo: "Relatório de produção",
        href: "/producao/relatorio",
        icone: Factory,
      },
    ],
  },
  {
    titulo: "Vendas",
    itens: [
      { titulo: "Pedidos de venda", href: "/vendas/pedidos", icone: FileText },
      {
        titulo: "Situação dos pedidos",
        href: "/vendas/pedidos/situacao",
        icone: PackageSearch,
      },
      {
        titulo: "Cancelamentos e estornos",
        href: "/vendas/pedidos/cancelamentos",
        icone: ArrowLeftRight,
      },
      { titulo: "Vendas da Loja", href: "/vendas", icone: BadgeDollarSign },
      {
        titulo: "Histórico de vendas",
        href: "/vendas/historico",
        icone: Receipt,
      },
    ],
  },
  {
    titulo: "Financeiro",
    itens: [
      { titulo: "Lançamentos", href: "/financeiro", icone: BadgeDollarSign },
      {
        titulo: "Contas a receber",
        href: "/financeiro/contas-receber",
        icone: BadgeDollarSign,
      },
      {
        titulo: "Fluxo de caixa",
        href: "/financeiro/fluxo-caixa",
        icone: Wallet,
      },
      {
        titulo: "Relatório de resultado",
        href: "/financeiro/resultado",
        icone: TrendingUp,
      },
    ],
  },
  {
    titulo: "Relatórios",
    itens: [{ titulo: "Relatórios", href: "/relatorios", icone: BarChart3 }],
  },
  {
    titulo: "Administração",
    itens: [
      { titulo: "Empresas", href: "/admin/empresas", icone: Building },
      { titulo: "Setores", href: "/admin/setores", icone: Network },
      { titulo: "Cargos", href: "/admin/cargos", icone: BriefcaseBusiness },
      { titulo: "Usuários", href: "/admin/usuarios", icone: UserCog },
      { titulo: "Auditoria", href: "/admin/auditoria", icone: ScrollText },
    ],
  },
]
