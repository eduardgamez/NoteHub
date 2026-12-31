export type BlockType = 'text' | 'code' | 'image' | 'checklist' | 'table' | 'list' | 'drawing';

export interface Point { x: number; y: number; pressure?: number }

export interface InkStroke {
  id: string;
  color: string;
  width: number;
  points: Point[];
  bounds: { x: number; y: number; width: number; height: number };
  anchorBlockId?: string;
  anchorOrigin?: Point;
  space?: 'block' | 'document';
}

export interface CanvasBlock {
  id: string;
  type: BlockType;
  isTitle?: boolean;
  layoutGroupId?: string;
  layoutColumnId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  content: string;
  tableColumnWidths?: number[];
  tableColumnCount?: number;
  tableRowHeights?: number[];
  tableRichText?: boolean;
  checklistRichText?: boolean;
  captionRichText?: boolean;
  language?: string;
  caption?: string;
  execution?: CodeExecution;
}

export interface CodeExecution {
  status: 'idle' | 'loading' | 'running' | 'success' | 'error';
  stdout?: string;
  result?: string;
  html?: string;
  image?: string;
  error?: string;
  durationMs?: number;
}

export interface Note {
  id: string;
  title: string;
  emoji: string;
  projectId: string;
  folderId?: string;
  updatedAt: number;
  blocks: CanvasBlock[];
  strokes: InkStroke[];
}

export interface Folder {
  id: string;
  projectId: string;
  parentId?: string;
  title: string;
  emoji?: string;
  context: FolderContext[];
}

export interface FolderContext {
  id: string;
  label: string;
  value: string;
}

export interface Project {
  id: string;
  title: string;
  emoji: string;
  context: FolderContext[];
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  color: 'green' | 'purple' | 'amber' | 'blue';
  projectId?: string;
  notes?: string;
  checklist?: ChecklistEntry[];
  /** Minutes before the start to notify on the iPhone. Without it, at the start. */
  alert?: number;
}

export interface ChecklistEntry { id: string; text: string; done: boolean }

export interface Task {
  id: string;
  title: string;
  done: boolean;
  due?: string;
  projectId?: string;
  reminder?: boolean;
  checklist: ChecklistEntry[];
}

export interface ReminderTemplate {
  id: string;
  title: string;
  items: string[];
}

export interface Exercise {
  id: string;
  name: string;
  category: string;
  equipment: string;
  notes?: string;
  /** Kg the empty bar or machine weighs, as the user last noted it. Only a reminder: nothing adds it to a set. */
  baseWeight?: number;
  /** Names other apps give it, chosen by the user in an import. */
  importNames?: string[];
}

/** An exercise can appear several times, each on its own; `id` tells them apart. Older ones have none. The repetitions are not shown: they only fill in the first workout. */
export interface RoutineExercise { id?: string; exerciseId: string; targetSets: number; repRange: string; restSeconds?: number }
export interface Routine { id: string; name: string; exercises: RoutineExercise[] }
export type WorkoutSetType = 'warmup' | 'failure' | 'drop';
export interface WorkoutSet { id: string; reps: number; weight: number; rir?: number; completed: boolean; /** When it was ticked, only for sets done in a live session. */ completedAt?: string; type?: WorkoutSetType; edited?: boolean; metrics?: Record<string, number> }
export interface WorkoutExerciseLog { /** Like the one of a routine exercise. */ id?: string; exerciseId: string; sets: WorkoutSet[]; notes?: string; restSeconds?: number; /** Exercises of a workout with the same number were done as a superset. */ superset?: number }
export interface Workout {
  id: string;
  routineId?: string;
  title: string;
  startedAt: string;
  endedAt?: string;
  notes?: string;
  /** What the user weighed that day, in kg. Kept in each workout so a later change never alters it. */
  bodyweight?: number;
  exercises: WorkoutExerciseLog[];
}

export interface ChatAttachment { id: string; name: string; mime: string; size: number; text: string; images: string[] }

export interface ChatMessageRecord { id: string; role: 'user' | 'assistant'; content: string; createdAt: number; sources?: Array<{ title: string; url: string }>; attachments?: ChatAttachment[] }
export interface AITextSelection { noteId: string; text: string; blockIds: string[] }
export type ProfileField = 'classes' | 'routines' | 'events' | 'style' | 'background' | 'topics';
/** What the user chose about the AI's own initiatives, and what it has already asked. */
export interface AssistantState { weeksAhead?: number; cleanupEveryDays?: number; askedWeeksAhead?: boolean; askedCleanup?: boolean; lastCleanupAt?: number; lastQuestionAt?: number; suggested?: string[]; /** When the gym section was turned off; 0 or absent while it is on. Its data stays. */ gymOffAt?: number }
export interface PersonalProfile { answers: Partial<Record<ProfileField, string>>; notes: string; updatedAt: number; /** When the AI last reviewed the whole memory. */ lastReviewAt?: number; assistant?: AssistantState }
export interface ProfileUpdate { field: ProfileField | 'notes'; value: string; replace?: Array<{ field: ProfileField | 'notes'; value: string }> }
export interface ChatSession { id: string; scope: string; title: string; createdAt: number; updatedAt: number; model?: string; profileSummary?: string; profileReadAt?: number; /** Condensed older part of a very long chat, up to and including the message summaryUntil. */ summary?: string; summaryUntil?: string }
export type ProposalKind = 'context.update' | 'calendar.create' | 'calendar.update' | 'calendar.delete' | 'calendar.cleanup.delete' | 'task.create' | 'task.update' | 'task.delete' | 'file.update' | 'file.block.create' | 'file.block.delete' | 'file.create' | 'profile.update'
  | 'gym.routine.save' | 'gym.routine.delete' | 'gym.workout.save' | 'gym.workout.delete' | 'gym.exercise.create' | 'gym.exercise.move' | 'gym.import.match' | 'gym.session.save' | 'gym.session.finish' | 'gym.session.delete';
export interface PendingProposal {
  id: string;
  threadId: string;
  kind: ProposalKind;
  title: string;
  description: string;
  before?: string;
  after: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
}

export type AppView = 'note' | 'project' | 'calendar' | 'gym' | 'settings' | 'profile' | 'trash' | 'projects' | 'search';

export interface TrashItems { projects?: Project[]; folders?: Folder[]; notes?: Note[]; calendarEvents?: CalendarEvent[]; tasks?: Task[]; routines?: Routine[]; workouts?: Workout[] }
export type TrashKind = 'project' | 'folder' | 'note' | 'event' | 'task' | 'routine' | 'workout';
/** One deletion, with everything it took: a project keeps its folders and notes. */
export interface TrashEntry extends TrashItems { id: string; kind: TrashKind; title: string; deletedAt: number }

export interface SyncCursor { userId: string; at: string }

export interface WorkspaceStateData {
  syncReceipts?: string[];
  syncHistoryReady?: boolean;
  /** Every operation of this account up to `at` (server time) is already reflected in this data and its receipts. */
  syncCursor?: SyncCursor;
  syncUserId?: string;
  /** Whether everything here is known to have been sent: `unsent` after opening without cloud settings, `merged` after joining an account. Absent before this was checked. */
  syncCheck?: 'done' | 'unsent' | 'merged';
  version: number;
  projects: Project[];
  folders: Folder[];
  notes: Record<string, Note>;
  activeNoteId: string;
  calendarEvents: CalendarEvent[];
  tasks: Task[];
  reminderTemplates: ReminderTemplate[];
  exercises: Exercise[];
  routines: Routine[];
  workouts: Workout[];
  chatThreads: Record<string, ChatMessageRecord[]>;
  chatSessions: Record<string, ChatSession>;
  activeChatIds: Record<string, string>;
  pendingProposals: PendingProposal[];
  personalProfile: PersonalProfile;
  /** What was deleted in the last 30 days. It is not synchronized: each device fills it from the deletions themselves. */
  trash?: TrashEntry[];
}

export type ToolMode = 'select' | 'pan' | 'ink' | 'eraser' | 'lasso';
