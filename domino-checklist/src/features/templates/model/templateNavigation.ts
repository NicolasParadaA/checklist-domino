export const CHECKLISTS_PATH = '/checklists'
export const CHECKLIST_CREATION_PATH = `${CHECKLISTS_PATH}/nueva`
export const CHECKLIST_DRAFT_QUERY_PARAM = 'borrador'

export function checklistDraftEditPath(versionId: string): string {
  return `${CHECKLIST_CREATION_PATH}?${CHECKLIST_DRAFT_QUERY_PARAM}=${encodeURIComponent(versionId)}`
}
