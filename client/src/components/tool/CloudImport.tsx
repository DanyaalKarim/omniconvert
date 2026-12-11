'use client';
/**
 * Import from Google Drive or Dropbox (SRS v2, Phase 18). The file is fetched in the browser
 * and then uploaded like any other, so the API needs no keys and never sees the user's cloud
 * accounts. Each button appears only when its keys are configured:
 *   Google Drive  NEXT_PUBLIC_GOOGLE_PICKER_API_KEY + NEXT_PUBLIC_GOOGLE_CLIENT_ID
 *                 (scope drive.file: access to the picked files only)
 *   Dropbox       NEXT_PUBLIC_DROPBOX_APP_KEY (Chooser, direct links)
 */
import { useState } from 'react';
import { Cloud } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

const GOOGLE_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY ?? '';
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const DROPBOX_APP_KEY = process.env.NEXT_PUBLIC_DROPBOX_APP_KEY ?? '';

export const cloudImportEnabled = Boolean((GOOGLE_API_KEY && GOOGLE_CLIENT_ID) || DROPBOX_APP_KEY);

/* Minimal shapes of the two vendor scripts. */
type GooglePickerDoc = { id: string; name: string; mimeType: string };
type GoogleGlobal = {
  accounts: {
    oauth2: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (response: { access_token?: string; error?: string }) => void;
      }) => { requestAccessToken: () => void };
    };
  };
  picker: {
    PickerBuilder: new () => GooglePickerBuilder;
    DocsView: new () => { setMimeTypes: (types: string) => unknown };
    Action: { PICKED: string };
    Feature: { MULTISELECT_ENABLED: string };
  };
};
type GooglePickerBuilder = {
  addView: (view: unknown) => GooglePickerBuilder;
  setOAuthToken: (token: string) => GooglePickerBuilder;
  setDeveloperKey: (key: string) => GooglePickerBuilder;
  enableFeature: (feature: string) => GooglePickerBuilder;
  setCallback: (
    callback: (data: { action: string; docs?: GooglePickerDoc[] }) => void
  ) => GooglePickerBuilder;
  build: () => { setVisible: (visible: boolean) => void };
};
type DropboxFile = { name: string; link: string };
type DropboxGlobal = {
  choose: (options: {
    linkType: 'direct';
    multiselect: boolean;
    extensions: string[];
    success: (files: DropboxFile[]) => void;
  }) => void;
};

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string, attributes: Record<string, string> = {}): Promise<void> {
  if (!scripts.has(src)) {
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        for (const [key, value] of Object.entries(attributes)) script.setAttribute(key, value);
        script.onload = () => resolve();
        script.onerror = () => {
          scripts.delete(src);
          reject(new Error('The import service could not be loaded.'));
        };
        document.head.appendChild(script);
      })
    );
  }
  return scripts.get(src) as Promise<void>;
}

async function download(url: string, name: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`“${name}” could not be downloaded.`);
  const blob = await response.blob();
  return new File([blob], name, { type: blob.type });
}

export function CloudImport({
  extensions,
  mimeTypes,
  multiple,
  onFiles,
}: {
  extensions: string[];
  mimeTypes: string[];
  multiple: boolean;
  onFiles: (files: File[]) => void;
}) {
  const { push } = useToast();
  const [loading, setLoading] = useState<'drive' | 'dropbox' | null>(null);
  const fail = (error: unknown) =>
    push({ tone: 'error', title: 'Import failed', message: (error as Error).message });

  async function fromDrive() {
    setLoading('drive');
    try {
      await Promise.all([
        loadScript('https://accounts.google.com/gsi/client'),
        loadScript('https://apis.google.com/js/api.js'),
      ]);
      const w = window as unknown as {
        google: GoogleGlobal;
        gapi: { load: (name: string, callback: () => void) => void };
      };
      await new Promise<void>((resolve) => w.gapi.load('picker', resolve));
      const token = await new Promise<string>((resolve, reject) => {
        w.google.accounts.oauth2
          .initTokenClient({
            client_id: GOOGLE_CLIENT_ID,
            scope: 'https://www.googleapis.com/auth/drive.file',
            callback: (response) =>
              response.access_token
                ? resolve(response.access_token)
                : reject(new Error('Google Drive access was not granted.')),
          })
          .requestAccessToken();
      });
      const view = new w.google.picker.DocsView();
      view.setMimeTypes(mimeTypes.join(','));
      let builder = new w.google.picker.PickerBuilder()
        .addView(view)
        .setOAuthToken(token)
        .setDeveloperKey(GOOGLE_API_KEY)
        .setCallback(async (data) => {
          if (data.action !== w.google.picker.Action.PICKED || !data.docs) return;
          try {
            const files = await Promise.all(
              data.docs.map((doc) =>
                download(
                  `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(doc.id)}?alt=media`,
                  doc.name,
                  {
                    Authorization: `Bearer ${token}`,
                  }
                )
              )
            );
            onFiles(files);
          } catch (error) {
            fail(error);
          }
        });
      if (multiple) builder = builder.enableFeature(w.google.picker.Feature.MULTISELECT_ENABLED);
      builder.build().setVisible(true);
    } catch (error) {
      fail(error);
    } finally {
      setLoading(null);
    }
  }

  async function fromDropbox() {
    setLoading('dropbox');
    try {
      await loadScript('https://www.dropbox.com/static/api/2/dropins.js', {
        id: 'dropboxjs',
        'data-app-key': DROPBOX_APP_KEY,
      });
      const { Dropbox } = window as unknown as { Dropbox: DropboxGlobal };
      Dropbox.choose({
        linkType: 'direct',
        multiselect: multiple,
        extensions,
        success: (picked) => {
          void Promise.all(picked.map((file) => download(file.link, file.name)))
            .then(onFiles)
            .catch(fail);
        },
      });
    } catch (error) {
      fail(error);
    } finally {
      setLoading(null);
    }
  }

  if (!cloudImportEnabled) return null;
  return (
    <div
      className="flex flex-wrap justify-center gap-2"
      role="group"
      aria-label="Import from cloud storage"
    >
      {GOOGLE_API_KEY && GOOGLE_CLIENT_ID && (
        <Button
          variant="secondary"
          size="sm"
          icon={<Cloud aria-hidden="true" />}
          loading={loading === 'drive'}
          loadingText="Opening…"
          onClick={fromDrive}
        >
          Google Drive
        </Button>
      )}
      {DROPBOX_APP_KEY && (
        <Button
          variant="secondary"
          size="sm"
          icon={<Cloud aria-hidden="true" />}
          loading={loading === 'dropbox'}
          loadingText="Opening…"
          onClick={fromDropbox}
        >
          Dropbox
        </Button>
      )}
    </div>
  );
}
