/** Janela de escolha do Google (Google Picker), carregada só no primeiro uso. */
export interface PickerSession {
  accessToken: string;
  apiKey: string;
  appId: string;
  scriptUrl: string;
}
export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  url: string;
}
interface PickerResponse {
  action: string;
  docs?: DriveItem[];
}
interface PickerView {
  setIncludeFolders(value: boolean): PickerView;
  setSelectFolderEnabled(value: boolean): PickerView;
  setMimeTypes(value: string): PickerView;
  setMode(value: unknown): PickerView;
  setParent(value: string): PickerView;
  setOwnedByMe(value: boolean): PickerView;
  setEnableDrives(value: boolean): PickerView;
}
interface PickerBuilder {
  addView(view: PickerView): PickerBuilder;
  enableFeature(feature: unknown): PickerBuilder;
  setOAuthToken(value: string): PickerBuilder;
  setDeveloperKey(value: string): PickerBuilder;
  setAppId(value: string): PickerBuilder;
  setOrigin(value: string): PickerBuilder;
  setLocale(value: string): PickerBuilder;
  setTitle(value: string): PickerBuilder;
  setCallback(callback: (data: PickerResponse) => void): PickerBuilder;
  build(): { setVisible(value: boolean): void; dispose?(): void };
}
interface PickerApi {
  PickerBuilder: new () => PickerBuilder;
  DocsView: new (viewId?: unknown) => PickerView;
  ViewId: Record<string, unknown>;
  DocsViewMode: Record<string, unknown>;
  Feature: Record<string, unknown>;
  Action: { PICKED: string; CANCEL: string };
}
type GoogleWindow = Window & {
  gapi?: { load(name: string, options: { callback: () => void; onerror: () => void }): void };
  google?: { picker?: PickerApi };
};

const FOLDER = 'application/vnd.google-apps.folder';
const UNAVAILABLE = 'A janela do Google Drive não abriu. Confira a conexão e tente de novo.';
let loading: Promise<PickerApi> | null = null;

function load(scriptUrl: string): Promise<PickerApi> {
  loading ??= new Promise<PickerApi>((resolve, reject) => {
    const fail = () => reject(new Error(UNAVAILABLE));
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.onerror = fail;
    script.onload = () => {
      const w = window as GoogleWindow;
      if (!w.gapi) return fail();
      w.gapi.load('picker', {
        callback: () => (w.google?.picker ? resolve(w.google.picker) : fail()),
        onerror: fail,
      });
    };
    document.head.append(script);
  }).catch((e) => {
    // Falha de rede não fica guardada: o próximo clique tenta de novo.
    loading = null;
    throw e;
  });
  return loading;
}

/** Escolha de arquivos ou de uma pasta; lista vazia quando a pessoa fecha a janela. */
export async function openDrivePicker(
  session: PickerSession,
  {
    title,
    folder = false,
    multiple = false,
    mimeTypes = [],
  }: { title: string; folder?: boolean; multiple?: boolean; mimeTypes?: string[] },
): Promise<DriveItem[]> {
  const picker = await load(session.scriptUrl);
  // A lista, e não a grade: o Orvya só alcança o que a pessoa escolhe, então não há miniatura para mostrar.
  const view = () => {
    const v = new picker.DocsView(folder ? picker.ViewId.FOLDERS : picker.ViewId.DOCS)
      .setIncludeFolders(true)
      .setMode(picker.DocsViewMode.LIST);
    if (folder) return v.setSelectFolderEnabled(true).setMimeTypes(FOLDER);
    return mimeTypes.length ? v.setMimeTypes(mimeTypes.join(',')) : v;
  };
  return new Promise((resolve) => {
    const builder = new picker.PickerBuilder()
      .addView(view().setParent('root'))
      .addView(view().setOwnedByMe(false))
      .addView(view().setEnableDrives(true))
      .setTitle(title)
      .setOAuthToken(session.accessToken)
      .setDeveloperKey(session.apiKey)
      .setAppId(session.appId)
      .setOrigin(window.location.origin)
      .setLocale('pt-BR')
      .setCallback((data) => {
        if (data.action !== picker.Action.PICKED && data.action !== picker.Action.CANCEL) return;
        const docs = data.action === picker.Action.PICKED ? (data.docs ?? []) : [];
        window.setTimeout(() => dialog.dispose?.(), 0);
        resolve(docs.map(({ id, name, mimeType, url }) => ({ id, name, mimeType, url })));
      });
    if (multiple) builder.enableFeature(picker.Feature.MULTISELECT_ENABLED);
    const dialog = builder.build();
    dialog.setVisible(true);
  });
}
