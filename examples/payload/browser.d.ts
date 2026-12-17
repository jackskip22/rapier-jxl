// SPDX-License-Identifier: MIT
export interface PrepareUploadOptions {
  effort?: 1 | 2 | 3;
  fidelity?: 'exact' | {quality: number};
  keepSmaller?: boolean;
}

export interface PreparedUploadFile {
  file: File;
  jxlFile: File | null;
  originalFile: File;
  converted: boolean;
  kept: boolean;
  originalFilesize: number;
  filesize: number;
}

export declare function prepareUploadFile(
  file: File,
  options?: PrepareUploadOptions,
): Promise<PreparedUploadFile>;

export declare function appendPreparedUpload(
  formData: FormData,
  prepared: PreparedUploadFile,
): FormData;

export default prepareUploadFile;
