import { requireUser } from "@/lib/auth";
import { getMySignature } from "@/lib/services/people";
import { UserRound, BriefcaseBusiness, ShieldCheck, Save, PenLine, Trash2 } from "lucide-react";
import { deleteMySignatureAction, saveMySignatureAction, updateMyProfileAction } from "./actions";
import { SubmitButton } from "@/components/forms/submit-button";
import { SectionTabs } from "@/components/navigation/section-tabs";
import { SignaturePad } from "@/components/signature/signature-pad";

export default async function MyProfilePage() {
  const [{ profile }, signature] = await Promise.all([requireUser(), getMySignature()]);
  const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.email;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div><p className="crm-kicker">Mi espacio</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Mis datos</h2><p className="mt-1 text-xs text-[#55545F]">Consulta tus datos laborales, mantén actualizada tu información personal y configura tu firma.</p></div>
      <SectionTabs items={[{ label: "Ficha", href: "/me", active: true }, { label: "Documentos", href: "/documents" }, { label: "Nóminas", href: "/my-payroll" }, { label: "Solicitudes", href: "/employee-requests" }]} />

      <section className="crm-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            {profile.avatar_url ? <img src={profile.avatar_url} alt={`Foto de ${fullName}`} className="h-14 w-14 rounded-2xl object-cover ring-1 ring-[#E3E2EC]"/> : <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-sm font-black text-brand-700">{(profile.first_name?.[0] || profile.email?.[0] || "U").toUpperCase()}</span>}
            <div><h3 className="text-lg font-bold tracking-[-.03em] text-[#111116]">{fullName}</h3><p className="mt-1 text-xs text-[#55545F]">{profile.job_title || "Empleado"}{profile.department ? ` · ${profile.department}` : ""}</p></div>
          </div>
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#F4F4F8] px-2.5 py-1 text-[9px] font-bold text-[#55545F]">{profile.role === "ADMIN" ? <ShieldCheck size={11}/> : <UserRound size={11}/>} {profile.role === "ADMIN" ? "Administrador" : "Empleado"}</span>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[.7fr_1.3fr]">
        <section className="crm-card rounded-2xl p-5">
          <div className="flex items-center gap-2"><BriefcaseBusiness size={15} className="text-brand-700"/><h3 className="text-xs font-bold text-[#111116]">Datos laborales</h3></div>
          <dl className="mt-4 space-y-3 text-xs">
            <div><dt className="text-[10px] text-[#8A8996]">Email corporativo</dt><dd className="font-semibold text-[#55545F]">{profile.email}</dd></div>
            <div><dt className="text-[10px] text-[#8A8996]">Puesto</dt><dd className="font-semibold text-[#55545F]">{profile.job_title || "—"}</dd></div>
            <div><dt className="text-[10px] text-[#8A8996]">Departamento</dt><dd className="font-semibold text-[#55545F]">{profile.department || "—"}</dd></div>
            <div><dt className="text-[10px] text-[#8A8996]">Fecha de alta</dt><dd className="font-semibold text-[#55545F]">{profile.start_date || "—"}</dd></div>
          </dl>
        </section>

        <form action={updateMyProfileAction} className="crm-card rounded-2xl p-5 sm:p-6">
          <div><h3 className="crm-form-title">Información personal</h3><p className="crm-form-copy">El puesto, el departamento y el rol los gestiona un administrador.</p></div>
          <div className="mt-5 max-w-2xl space-y-4">
            <div><label className="crm-label" htmlFor="me-firstName">Nombre</label><input id="me-firstName" name="firstName" defaultValue={profile.first_name || ""} className="crm-field"/></div>
            <div><label className="crm-label" htmlFor="me-lastName">Apellidos</label><input id="me-lastName" name="lastName" defaultValue={profile.last_name || ""} className="crm-field"/></div>
            <div><label className="crm-label" htmlFor="me-phone">Teléfono</label><input id="me-phone" name="phone" defaultValue={profile.phone || ""} className="crm-field"/></div>
            <div><label className="crm-label" htmlFor="me-emergency">Contacto de emergencia</label><input id="me-emergency" name="emergencyContact" defaultValue={profile.emergency_contact || ""} className="crm-field"/><p className="crm-help">Indica nombre y teléfono de la persona de contacto.</p></div>
            <div><label className="crm-label" htmlFor="me-address">Dirección</label><input id="me-address" name="address" defaultValue={profile.address || ""} className="crm-field"/></div>
            <div><label className="crm-label" htmlFor="me-city">Ciudad</label><input id="me-city" name="city" defaultValue={profile.city || ""} className="crm-field"/></div>
            <div><label className="crm-label" htmlFor="me-postalCode">Código postal</label><input id="me-postalCode" name="postalCode" defaultValue={profile.postal_code || ""} className="crm-field"/></div>
            <div><label className="crm-label" htmlFor="me-country">País</label><input id="me-country" name="country" defaultValue={profile.country || ""} className="crm-field"/></div>
          </div>
          <div className="mt-6 border-t border-[#E3E2EC] pt-5"><SubmitButton pendingText="Guardando tus datos…"><Save size={14}/> Guardar mis datos</SubmitButton></div>
        </form>
      </div>

      <section id="firma" className="crm-card scroll-mt-24 rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2"><PenLine size={15} className="text-brand-700"/><h3 className="crm-form-title">Mi firma</h3></div>
            <p className="crm-form-copy">Se utilizará al confirmar la recepción de tus nóminas. Cada nómina guarda una copia de la firma usada en ese momento.</p>
          </div>
          {signature.updatedAt && <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[9px] font-bold text-brand-700">Actualizada {new Date(signature.updatedAt).toLocaleDateString("es-ES")}</span>}
        </div>
        <form action={saveMySignatureAction} className="mt-5 max-w-2xl">
          <SignaturePad existingImageUrl={signature.signedUrl}/>
          <div className="mt-4 flex flex-wrap gap-2">
            <SubmitButton pendingText="Guardando firma…"><PenLine size={13}/> Guardar firma</SubmitButton>
          </div>
        </form>
        {signature.storagePath && (
          <form action={deleteMySignatureAction} className="mt-3">
            <SubmitButton variant="danger" pendingText="Eliminando firma…"><Trash2 size={13}/> Eliminar firma guardada</SubmitButton>
          </form>
        )}
      </section>
    </div>
  );
}
