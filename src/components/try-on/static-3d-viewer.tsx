export default function Static3DViewer({ modelUrl }: { modelUrl: string | null }) {
  return (
    <div className="grid h-full min-h-[320px] w-full place-items-center px-8 text-center">
      <div>
        <p className="studio-mono text-[var(--app-fg)]">3D View · Coming Soon</p>
        <p className="mt-2 max-w-sm text-xs leading-5 text-[var(--app-muted)]">
          Khung hiển thị đã sẵn sàng nhận URL mô hình GLB hoặc GLTF khi có dịch vụ chuyển đổi.
        </p>
        {modelUrl && <p className="mt-3 break-all text-xs text-[var(--app-muted)]">{modelUrl}</p>}
      </div>
    </div>
  );
}
