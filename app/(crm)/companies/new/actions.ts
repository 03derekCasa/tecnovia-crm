"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { companySchema } from "@/lib/validations/company";
import { createCompany } from "@/lib/services/companies";
export async function createCompanyAction(formData: FormData){
 const parsed=companySchema.safeParse({name:formData.get("name"),tradeName:formData.get("tradeName"),taxId:formData.get("taxId"),email:formData.get("email"),phone:formData.get("phone"),website:formData.get("website"),address:formData.get("address"),city:formData.get("city"),postalCode:formData.get("postalCode"),country:formData.get("country"),notes:formData.get("notes")});
 if(!parsed.success) throw new Error("Los datos de la empresa no son válidos.");
 const company=await createCompany(parsed.data); revalidatePath("/companies"); revalidatePath("/dashboard"); redirect(`/companies/${company.id}`);
}
