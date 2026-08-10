export interface FileUploadConfig {
  resumeFile: string | null;
  avatar: string | null;
  portfolio: string | null;
}

export const fileConfig: FileUploadConfig = {
  resumeFile: process.env.RESUME_FILE_PATH?.trim() || null,
  avatar: process.env.AVATAR_FILE_PATH?.trim() || null,
  portfolio: process.env.PORTFOLIO_FILE_PATH?.trim() || null,
};

export function configuredPathForFieldType(fieldType: string): string | null {
  if (fieldType === "resume.file") return fileConfig.resumeFile;
  if (fieldType === "avatar.file") return fileConfig.avatar;
  if (fieldType === "attachment.file") return fileConfig.portfolio;
  return null;
}

export function isFileFieldType(fieldType: string): boolean {
  return fieldType === "resume.file" ||
    fieldType === "attachment.file" ||
    fieldType === "avatar.file";
}
