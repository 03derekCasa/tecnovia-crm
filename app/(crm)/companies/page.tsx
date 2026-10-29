import Link from "next/link";
import { listCompanies } from "@/lib/services/companies";
import { EmptyState } from "@/components/ui/empty-state";
import { Search, Plus, Building2, Mail, MapPin, ArrowUpRight } from "lucide-react";

export default async function CompaniesPage(props: { searchParams: Promise<{ q?: string }> }) {
  const searchParams = await props.searchParams;
  const companies = await listCompanies(searchParams.q);
  const searching = Boolean(searchParams.q?.trim());
  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="crm-kicker">Cuentas</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Empresas</h2><p className="mt-1 text-xs text-[#55545F]">Directorio de cuentas con sus contactos y actividad comercial.</p></div>
        <Link href="/companies/new" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31]"><Plus size={15}/> Nueva empresa</Link>
      </header>

      <form className="crm-toolbar flex max-w-2xl items-center gap-2" role="search">
        <label htmlFor="company-search" className="sr-only">Buscar empresas</label>
        <Search size={16} className="ml-1 text-[#8A8996]"/>
        <input id="company-search" name="q" defaultValue={searchParams.q} placeholder="Nombre, email, ciudad o NIF" className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-xs text-[#111116] outline-none placeholder:text-[#8A8996]"/>
        <button className="rounded-[9px] bg-[#111116] px-3 py-2 text-[10px] font-bold text-white">Buscar</button>
        {searching && <Link href="/companies" className="rounded-[9px] px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
      </form>

      {companies.length === 0 ? (
        <EmptyState icon={<Building2 size={20}/>} title={searching ? "No hay coincidencias" : "Todavía no tienes empresas"} description={searching ? "Prueba con otro término de búsqueda." : "Crea la primera empresa para asociar contactos y oportunidades."} action={<Link href="/companies/new" className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white"><Plus size={14}/> Añadir empresa</Link>} />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-[#E3E2EC] px-5 py-3.5"><p className="text-[10px] font-bold text-[#55545F]">{companies.length} empresa{companies.length === 1 ? "" : "s"}</p><p className="text-[9px] text-[#8A8996]">Lista de cuentas</p></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left"><thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]"><tr><th className="px-5 py-3">Empresa</th><th className="px-4 py-3">Contacto</th><th className="px-4 py-3">Ubicación</th><th className="px-5 py-3 text-right">Acción</th></tr></thead><tbody className="divide-y divide-[#E3E2EC]">
            {companies.map((c:any)=><tr key={c.id} className="crm-table-row"><td className="px-5 py-3.5"><div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700"><Building2 size={16}/></span><div><Link href={`/companies/${c.id}`} className="text-xs font-bold text-[#111116] hover:underline">{c.name}</Link><p className="mt-0.5 text-[10px] text-[#8A8996]">{c.trade_name || "Cuenta de empresa"}</p></div></div></td><td className="px-4 py-3.5 text-xs text-[#55545F]">{c.email ? <span className="inline-flex items-center gap-1.5"><Mail size={13} className="text-[#8A8996]"/>{c.email}</span> : c.phone || "—"}</td><td className="px-4 py-3.5 text-xs text-[#55545F]">{c.city ? <span className="inline-flex items-center gap-1.5"><MapPin size={13} className="text-[#8A8996]"/>{c.city}{c.country ? `, ${c.country}` : ""}</span> : "—"}</td><td className="px-5 py-3.5 text-right"><Link href={`/companies/${c.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[#F4F4F8] px-2.5 text-[10px] font-bold text-[#55545F] hover:bg-brand-50 hover:text-brand-700">Abrir <ArrowUpRight size={12}/></Link></td></tr>)}
          </tbody></table></div>
        </div>
      )}
    </div>
  );
}
