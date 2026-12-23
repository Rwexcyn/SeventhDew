import { BackupTimeMachine } from "../../../components/BackupTimeMachine";

export const metadata = { title: "一键备份时光机 · 柒墨" };
export const dynamic = "force-dynamic";

export default function BackupsSettingsPage() {
  return (
    <div className="settings-page">
      <BackupTimeMachine />
    </div>
  );
}
