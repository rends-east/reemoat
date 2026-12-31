export const OPERATOR = {
  tradingName: "Reemoat",
  legalName: "Nikita Kinelovsky",
  legalForm: "Individual Entrepreneur (ინდივიდუალური მეწარმე), registered in Georgia",
  registrationNumber: "306567943",
  address: null,
  email: "info@reemoat.com",
  mailProvider: "Namecheap, Inc. (Private Email), in the United States",
  instance: "team.reemoat.com",
  ordering: "get.reemoat.com",
} as const;

export function operatorIncomplete(): readonly string[] {
  return (["legalName", "registrationNumber", "mailProvider"] as const).filter((field) =>
    OPERATOR[field].startsWith("TODO"),
  );
}

export function legalPublishable(): boolean {
  return operatorIncomplete().length === 0;
}
