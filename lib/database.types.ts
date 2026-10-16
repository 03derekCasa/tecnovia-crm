export type RequestStatus = "NEW" | "IN_PROGRESS" | "CONTACTED" | "COMPLETED" | "CANCELLED";
export type AppRole = "ADMIN" | "EMPLOYEE";
export type OpportunityStage = "NEW" | "QUALIFIED" | "PROPOSITION" | "WON" | "LOST";
export type EmployeeRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type AbsenceStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type CoverageStatus = "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELLED";

export interface Database {
  public: {
    Tables: {
      companies: {
        Row: {
          id: string;
          name: string;
          normalized_name: string;
          trade_name: string | null;
          tax_id: string | null;
          email: string | null;
          phone: string | null;
          website: string | null;
          address: string | null;
          city: string | null;
          postal_code: string | null;
          country: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          normalized_name: string;
          trade_name?: string | null;
          tax_id?: string | null;
          email?: string | null;
          phone?: string | null;
          website?: string | null;
          address?: string | null;
          city?: string | null;
          postal_code?: string | null;
          country?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["companies"]["Insert"]>;
        Relationships: [];
      };
      contacts: {
        Row: {
          id: string;
          company_id: string | null;
          first_name: string;
          last_name: string | null;
          email: string;
          normalized_email: string;
          phone: string | null;
          job_title: string | null;
          address: string | null;
          city: string | null;
          postal_code: string | null;
          country: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          company_id?: string | null;
          first_name: string;
          last_name?: string | null;
          email: string;
          normalized_email: string;
          phone?: string | null;
          job_title?: string | null;
          address?: string | null;
          city?: string | null;
          postal_code?: string | null;
          country?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["contacts"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "contacts_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          }
        ];
      };
      requests: {
        Row: {
          id: string;
          contact_id: string | null;
          company_id: string | null;
          lead_first_name: string | null;
          lead_last_name: string | null;
          lead_email: string | null;
          lead_phone: string | null;
          lead_company_name: string | null;
          subject: string;
          message: string;
          status: RequestStatus;
          source: string;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          contact_id?: string | null;
          company_id?: string | null;
          lead_first_name?: string | null;
          lead_last_name?: string | null;
          lead_email?: string | null;
          lead_phone?: string | null;
          lead_company_name?: string | null;
          subject: string;
          message: string;
          status?: RequestStatus;
          source?: string;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["requests"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "requests_contact_id_fkey";
            columns: ["contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "requests_company_id_fkey";
            columns: ["company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["id"];
          }
        ];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: { request_status: RequestStatus };
    CompositeTypes: Record<string, never>;
  };
}
