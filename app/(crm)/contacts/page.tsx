import Link from "next/link";
import { listContacts } from "@/lib/services/contacts";
import { EmptyState } from "@/components/ui/empty-state";
import { Search, Plus, Mail, Phone, Building2, ArrowUpRight, Users } from "lucide-react";

export default async function ContactsPage(props: { searchParams: Promise<{ q?: string }> }) {
  const searchParams = await props.searchParams;
  const contacts = await listContacts(searchParams.q);
  const searching = Boolean(searchParams.q?.trim());
  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="crm-kicker">Directorio</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Contactos</h2>
          <p className="mt-1 text-xs text-[#55545F]">Busca, filtra y abre la ficha completa de cada persona.</p>
        </div>
        <Link href="/contacts/new" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31]"><Plus size={15}/> Nuevo contacto</Link>
      </header>

      <form className="crm-toolbar flex max-w-2xl items-center gap-2" role="search">
        <label htmlFor="contact-search" className="sr-only">Buscar contactos</label>
        <Search size={16} className="ml-1 text-[#8A8996]" />
        <input id="contact-search" name="q" defaultValue={searchParams.q} placeholder="Nombre, email, empresa o teléfono" className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-xs text-[#111116] outline-none placeholder:text-[#8A8996]" />
        <button className="rounded-[9px] bg-[#111116] px-3 py-2 text-[10px] font-bold text-white hover:bg-[#2a2a31]">Buscar</button>
        {searching && <Link href="/contacts" className="rounded-[9px] px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
      </form>

      {contacts.length === 0 ? (
        <EmptyState
          icon={<Users size={20}/>} 
          title={searching ? "No hay coincidencias" : "Todavía no tienes contactos"}
          description={searching ? "Prueba con otro nombre, email o empresa." : "Los contactos que crees o conviertas desde una solicitud aparecerán aquí."}
          action={<Link href="/contacts/new" className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white"><Plus size={14}/> Añadir contacto</Link>}
        />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-[#E3E2EC] px-5 py-3.5">
            <p className="text-[10px] font-bold text-[#55545F]">{contacts.length} resultado{contacts.length === 1 ? "" : "s"}</p>
            <p className="text-[9px] text-[#8A8996]">Haz clic en un nombre para abrir su ficha</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
                <tr><th className="px-5 py-3">Contacto</th><th className="px-4 py-3">Empresa</th><th className="px-4 py-3">Teléfono</th><th className="px-5 py-3 text-right">Acción</th></tr>
              </thead>
              <tbody className="divide-y divide-[#E3E2EC]">
                {contacts.map((c: any) => (
                  <tr key={c.id} className="crm-table-row">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-[10px] font-bold text-brand-700">{c.first_name?.[0]}{c.last_name?.[0]}</span>
                        <div><Link href={`/contacts/${c.id}`} className="text-xs font-bold text-[#111116] hover:underline">{c.first_name} {c.last_name}</Link><p className="mt-0.5 flex items-center gap-1 text-[10px] text-[#8A8996]"><Mail size={10}/>{c.email}</p></div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]"><span className="inline-flex items-center gap-1.5"><Building2 size={13} className="text-[#8A8996]"/>{c.companies?.name || "Sin empresa"}</span></td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]">{c.phone ? <span className="inline-flex items-center gap-1.5"><Phone size={13} className="text-[#8A8996]"/>{c.phone}</span> : "—"}</td>
                    <td className="px-5 py-3.5 text-right"><Link href={`/contacts/${c.id}`} aria-label={`Abrir ficha de ${c.first_name}`} className="inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[#F4F4F8] px-2.5 text-[10px] font-bold text-[#55545F] hover:bg-brand-50 hover:text-brand-700">Abrir <ArrowUpRight size={12}/></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
