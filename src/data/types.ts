export interface NavItem {
  id: string;
  title: string;
  url: string;
  logo?: string;
  icon?: {
    type: "url" | "bg";
    value: string;
  };
  group: string;
  description?: string;
  defaultOrder?: number;
  isDeleted?: boolean;
}

export interface NavGroup {
  id: string;
  title: string;
  description?: string;
  defaultOrder?: number;
  isDeleted?: boolean;
}
