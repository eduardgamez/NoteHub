import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkspaceBackups } from './WorkspaceBackups';
import { workspaceBackups, type WorkspaceBackup } from '../../lib/storage';
import { saveFile } from '../../lib/saveFile';
vi.mock('../../lib/storage', () => ({ workspaceBackups: vi.fn(), loadWorkspace: vi.fn(), saveWorkspace: vi.fn(), scheduleWorkspaceSave: vi.fn(), preserveWorkspace: vi.fn(), preserveInBackground: vi.fn() }));
vi.mock('../../lib/saveFile', () => ({ saveFile: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const copy = (day: number) => ({ savedAt: Date.UTC(2026, 0, day), data: { day } }) as unknown as WorkspaceBackup;

it('downloads the newest copy, even one saved after Settings opened, and shows no list', async () => {
  vi.mocked(workspaceBackups).mockResolvedValueOnce([copy(2), copy(1)]).mockResolvedValueOnce([copy(3), copy(2), copy(1)]);
  render(<WorkspaceBackups />);
  fireEvent.click(await screen.findByRole('button', { name: 'Descargar última copia' }));
  await waitFor(() => expect(saveFile).toHaveBeenCalledOnce());
  expect(saveFile).toHaveBeenCalledWith('NoteHub-2026-01-03T00-00-00-000Z.json', 'application/json', JSON.stringify({ day: 3 }, null, 2));
  expect(screen.getAllByRole('button')).toHaveLength(3);
});

it('offers only the current data when there are no copies', async () => {
  vi.mocked(workspaceBackups).mockResolvedValue([]);
  render(<WorkspaceBackups />);
  await waitFor(() => expect(workspaceBackups).toHaveBeenCalled());
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Descargar datos actuales', 'Restaurar una copia']);
});
