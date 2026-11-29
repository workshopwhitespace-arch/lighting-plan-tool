export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type SymbolType =
  | "trimless"
  | "cob"
  | "square_cob"
  | "rectangle_cob"
  | "downlight"
  | "surface"
  | "magnetic_track"
  | "wall_washer"
  | "laser_blade"
  | "belt_light"
  | "spot"
  | "batten"
  | "emergency"
  | "flood";
export type DrawingKind = "image" | "pdf";
export type ExportFormat = "pptx" | "pdf";

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string | null;
          full_name: string | null;
          avatar_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email?: string | null;
          full_name?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string | null;
          full_name?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      projects: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          client: string;
          notes: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          user_id: string;
          name: string;
          client?: string;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          client?: string;
          notes?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      floors: {
        Row: {
          id: string;
          project_id: string;
          name: string;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          project_id: string;
          name: string;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          name?: string;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      drawings: {
        Row: {
          id: string;
          floor_id: string;
          project_id?: string | null;
          kind: DrawingKind;
          name: string;
          mime: string;
          size_bytes: number;
          width: number;
          height: number;
          page_count: number | null;
          page: number | null;
          storage_path: string;
          imported_at: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          floor_id: string;
          project_id?: string | null;
          kind: DrawingKind;
          name: string;
          mime: string;
          size_bytes: number;
          width: number;
          height: number;
          page_count?: number | null;
          page?: number | null;
          storage_path: string;
          imported_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          floor_id?: string;
          project_id?: string | null;
          kind?: DrawingKind;
          name?: string;
          mime?: string;
          size_bytes?: number;
          width?: number;
          height?: number;
          page_count?: number | null;
          page?: number | null;
          storage_path?: string;
          imported_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      fixtures: {
        Row: {
          id: string;
          user_id: string | null;
          family: string;
          model: string;
          description: string;
          wattage: number | null;
          finish: string;
          cct: string;
          color: string;
          symbol: SymbolType;
          image_url: string | null;
          automation_eligible: boolean;
          is_archived: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          user_id?: string | null;
          family: string;
          model: string;
          description?: string;
          wattage?: number | null;
          finish?: string;
          cct?: string;
          color?: string;
          symbol?: SymbolType;
          image_url?: string | null;
          automation_eligible?: boolean;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string | null;
          family?: string;
          model?: string;
          description?: string;
          wattage?: number | null;
          finish?: string;
          cct?: string;
          color?: string;
          symbol?: SymbolType;
          image_url?: string | null;
          automation_eligible?: boolean;
          is_archived?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      fixture_instances: {
        Row: {
          id: string;
          floor_id: string;
          type_id: string;
          model: string;
          wattage: number;
          finish: string;
          cct: string;
          color: string;
          symbol: SymbolType;
          x: number;
          y: number;
          is_automated: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          floor_id: string;
          type_id: string;
          model: string;
          wattage?: number;
          finish?: string;
          cct?: string;
          color?: string;
          symbol?: SymbolType;
          x?: number;
          y?: number;
          is_automated?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          floor_id?: string;
          type_id?: string;
          model?: string;
          wattage?: number;
          finish?: string;
          cct?: string;
          color?: string;
          symbol?: SymbolType;
          x?: number;
          y?: number;
          is_automated?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      lighting_runs: {
        Row: {
          id: string;
          floor_id: string;
          type_id: string;
          path_points: Json;
          wattage: number;
          color: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          floor_id: string;
          type_id: string;
          path_points?: Json;
          wattage?: number;
          color?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          floor_id?: string;
          type_id?: string;
          path_points?: Json;
          wattage?: number;
          color?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      export_records: {
        Row: {
          id: string;
          project_id: string;
          user_id: string;
          format: ExportFormat;
          filename: string;
          storage_path: string;
          created_at: string;
        };
        Insert: {
          id: string;
          project_id: string;
          user_id: string;
          format: ExportFormat;
          filename: string;
          storage_path: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          user_id?: string;
          format?: ExportFormat;
          filename?: string;
          storage_path?: string;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
