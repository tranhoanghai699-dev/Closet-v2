export default function Static3DViewer({ modelUrl }: { modelUrl: string | null }) {
  return (
    <div className="grid aspect-[4/5] place-items-center bg-stone-100 px-8 text-center sm:aspect-video">
      <div>
        <p className="text-sm font-medium text-stone-800">3D View · Coming Soon</p>
        <p className="mt-2 max-w-sm text-xs leading-5 text-stone-600">
          Khung hiển thị đã sẵn sàng nhận URL mô hình GLB hoặc GLTF khi có dịch vụ chuyển đổi.
        </p>
        {modelUrl && <p className="mt-3 break-all text-xs text-stone-500">{modelUrl}</p>}
      </div>
    </div>
  );
}
