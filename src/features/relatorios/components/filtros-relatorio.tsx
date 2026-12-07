"use client"

import { Input } from "@/components/ui/input"
import { SearchSelect } from "@/features/erp/components/seletor-pesquisavel"
import type { FiltroId, OpcaoFiltro, ValoresFiltros } from "../tipos"

type Props = {
  suportados: FiltroId[]
  valores: ValoresFiltros
  onChange: (valores: ValoresFiltros) => void
  produtos: OpcaoFiltro[]
  setores: OpcaoFiltro[]
  rotuloBusca?: string
}

/** Filtros compartilhados por todos os relatórios; cada um mostra só os seus. */
export function FiltrosRelatorio({
  suportados,
  valores,
  onChange,
  produtos,
  setores,
  rotuloBusca = "Busca",
}: Props) {
  const alterar = (parcial: Partial<ValoresFiltros>) =>
    onChange({ ...valores, ...parcial })

  return (
    <div className="flex flex-wrap items-end gap-3">
      {suportados.includes("periodo") && (
        <>
          <label className="flex flex-col gap-1 text-sm">
            De
            <Input
              type="date"
              value={valores.de}
              onChange={(e) => alterar({ de: e.target.value })}
              className="w-[160px]"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Até
            <Input
              type="date"
              value={valores.ate}
              onChange={(e) => alterar({ ate: e.target.value })}
              className="w-[160px]"
            />
          </label>
        </>
      )}
      {suportados.includes("produto") && (
        <div className="flex w-full flex-col gap-1 text-sm sm:w-[260px]">
          <span>Produto</span>
          <SearchSelect
            label="Produto"
            options={produtos}
            value={valores.idProduto}
            onValueChange={(idProduto) => alterar({ idProduto })}
            placeholder="Todos os produtos"
          />
        </div>
      )}
      {suportados.includes("setor") && (
        <div className="flex w-full flex-col gap-1 text-sm sm:w-[220px]">
          <span>Setor</span>
          <SearchSelect
            label="Setor"
            options={setores}
            value={valores.idSetor}
            onValueChange={(idSetor) => alterar({ idSetor })}
            placeholder="Todos os setores"
          />
        </div>
      )}
      {suportados.includes("ordem") && (
        <label className="flex w-full flex-col gap-1 text-sm sm:w-[260px]">
          Número da ordem de produção
          <Input
            value={valores.numeroOrdem}
            onChange={(e) => alterar({ numeroOrdem: e.target.value })}
            maxLength={50}
          />
        </label>
      )}
      {suportados.includes("busca") && (
        <label className="flex w-full flex-col gap-1 text-sm sm:w-[220px]">
          {rotuloBusca}
          <Input
            value={valores.busca}
            onChange={(e) => alterar({ busca: e.target.value })}
            placeholder="Texto livre"
            maxLength={100}
          />
        </label>
      )}
    </div>
  )
}
