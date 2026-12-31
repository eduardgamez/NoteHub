import { t } from '../../i18n';
import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { workspaceDataFrom, useWorkspace } from '../../store/useWorkspace';
import { workspaceBackups } from '../../lib/storage';
import { saveFile } from '../../lib/saveFile';
import { RestoreCopy } from './RestoreCopy';
import type { WorkspaceStateData } from '../../types';
const download = (data: WorkspaceStateData, stamp: number) => saveFile(`NoteHub-${new Date(stamp).toISOString().replace(/[:.]/g, '-')}.json`, 'application/json', JSON.stringify(data, null, 2));
export function WorkspaceBackups() {
  const [hasBackup, setHasBackup] = useState(false);
  useEffect(() => { void workspaceBackups().then((backups) => setHasBackup(backups.length > 0)); }, []);
  // Read again on click: a newer copy may have been saved since Settings opened.
  const downloadLatest = async () => { const [latest] = await workspaceBackups(); if (latest) await download(latest.data, latest.savedAt); };
  return <section className="settings-section column"><div className="settings-copy"><div><h2>{t('Copias de seguridad')}</h2><p>{t('Se conserva una copia local antes de cargar datos y periódicamente mientras trabajas. Las copias permanecen en este dispositivo.')}</p></div></div><div className="workspace-backups"><button className="secondary-button" onClick={() => download(workspaceDataFrom(useWorkspace.getState()), Date.now())}><Download size={14} />{t('Descargar datos actuales')}</button>{hasBackup && <button className="secondary-button" onClick={() => void downloadLatest()}><Download size={14} />{t('Descargar última copia')}</button>}<RestoreCopy /></div></section>;
}
