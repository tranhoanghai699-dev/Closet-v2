# Hướng dẫn chạy và dùng thử Closet-v2

Tài liệu dành cho Windows và PowerShell. Ứng dụng chạy tại `http://localhost:3000`, dùng MySQL để lưu tài khoản/tủ đồ và Cloudinary để lưu ảnh trang phục.

## 1. Yêu cầu

- Docker Desktop đang chạy.
- Node.js phiên bản 22 trở lên và npm, nếu muốn chạy ứng dụng trực tiếp ngoài Docker.
- Tài khoản Cloudinary với `cloud name`, `API key` và `API secret`.

## 2. Cấu hình lần đầu

Mở PowerShell tại thư mục dự án:

```powershell
Set-Location -LiteralPath 'D:\Closet-v2'
```

Tạo file môi trường riêng từ mẫu nếu chưa có:

```powershell
Copy-Item .env.example .env
```

Mở `.env` bằng VS Code hoặc trình soạn thảo văn bản. Thay các giá trị mẫu bằng:

- Mật khẩu MySQL cục bộ riêng cho `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD` và `DB_PASSWORD`. `DB_PASSWORD` phải khớp với `MYSQL_PASSWORD`.
- Email và mật khẩu admin ban đầu (`INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD`). Mật khẩu cần dài ít nhất 12 ký tự; hãy dùng mật khẩu ngẫu nhiên.
- Cloudinary `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` và `CLOUDINARY_API_SECRET`.
- Giữ `DB_SSL_CA=.local-certs/ca.pem`.
- Chọn provider bằng `TRYON_PROVIDER=mock`, `gemini` hoặc `huggingface`; `USE_MOCK_AI` chỉ là cấu hình tương thích cũ nếu không đặt `TRYON_PROVIDER`.
- Dùng Gemini: điền `GEMINI_API_KEY` ở server và giữ model `GEMINI_IMAGE_MODEL=gemini-nano-banana-3` (có thể đổi nếu cần).
- Dùng Hugging Face: đặt `HF_SPACE_ID=franciszzj/Leffa`, `HF_ACCESSORY_SPACE_ID=linoyts/Qwen-Image-Edit-2511-Fast` và điền `HF_TOKEN` ở server. Leffa ghép quần áo tuần tự; áo/áo khoác dùng `viton_hd`, còn quần/đầm dùng `dress_code`. Nếu chọn mũ, túi hoặc giày, Qwen nhận ảnh người mẫu cùng tất cả phụ kiện trong một lượt. Có thể chỉnh `HF_ACCESSORY_NUM_INFERENCE_STEPS` từ 1 đến 8 (mặc định 4). Kết quả được lưu trên Cloudinary. Token không được đưa vào frontend; Space ZeroGPU có quota và có thể ngủ/quá tải.
- Khi chọn Gemini hoặc Hugging Face, ảnh đầu vào và kết quả được xử lý ở worker backend. Không dùng tiền tố `VITE_` và không đưa secret vào frontend.
- Khi chạy Next.js trực tiếp ngoài Docker, Redis cần truy cập được tại `REDIS_HOST`/`REDIS_PORT` (mặc định `127.0.0.1:6379`).

Không gửi, chụp màn hình, hoặc commit file `.env`. File này và chứng thư MySQL được Git bỏ qua. Nếu dùng bản phát triển đã cấu hình sẵn, lấy email/mật khẩu admin từ thông tin cài đặt riêng; không thay mật khẩu trong `.env` để đặt lại mật khẩu của admin đã tồn tại.

> **Bảo mật:** không chia sẻ hoặc commit `.env`. Nếu Gemini API key đã từng được gửi trong hội thoại, ảnh chụp hoặc nơi công khai, hãy thu hồi khóa đó và tạo khóa mới trước khi cấu hình `GEMINI_API_KEY`. Nếu Cloudinary API secret từng bị lộ, hãy tạo API secret mới trong Cloudinary Console. Không đặt secret trực tiếp trong `docker-compose.yml`.

## 3. Khởi chạy bằng Docker

Khởi động web, MySQL và Redis:

```powershell
docker compose up --build -d
```

Lệnh này chạy MySQL, bộ xuất CA công khai để kết nối TLS, Redis cho hàng đợi thử đồ và ứng dụng web. Kiểm tra trạng thái:

```powershell
docker compose ps
```

Chờ `mysql`, `mysql-ca-export` và `redis` báo `healthy`, rồi mở:

- Ứng dụng: <http://localhost:3000>
- Kiểm tra MySQL: <http://localhost:3000/api/health>

Health check bình thường trả về:

```json
{"status":"ok","database":"connected"}
```

Hai cổng web `3000` và MySQL `3307` chỉ mở trên máy cục bộ. Nếu đây là lần chạy đầu, ứng dụng tự tạo các bảng xác thực còn thiếu và tạo admin từ `INITIAL_ADMIN_EMAIL`/`INITIAL_ADMIN_PASSWORD` khi chưa có admin đang hoạt động.

### Dừng và chạy lại

```powershell
docker compose stop
docker compose start
```

Xem log khi cần tìm lỗi:

```powershell
docker compose logs --tail 100 web
docker compose logs --tail 100 mysql
docker compose logs --tail 50 mysql-ca-export
```

Không dùng `docker compose down -v` để xử lý lỗi thông thường: tùy chọn `-v` xóa volume MySQL và toàn bộ dữ liệu trong đó.

## 4. Chạy ứng dụng ngoài Docker (tùy chọn)

Trước tiên, bảo đảm Docker MySQL và dịch vụ xuất CA đang chạy, `.env` đã cấu hình và `.local-certs\ca.pem` đã được tạo. Sau đó mở PowerShell:

```powershell
Set-Location -LiteralPath 'D:\Closet-v2'
npm ci
npm run dev
```

Mở <http://localhost:3000>. Dừng máy chủ phát triển bằng `Ctrl+C`.

## 5. Đăng nhập và dùng thử tủ đồ

1. Mở <http://localhost:3000>.
2. Với tài khoản admin ban đầu, đăng nhập bằng email và mật khẩu đã cấu hình trong `.env` khi khởi tạo. Người dùng mới có thể bấm **Đăng ký**; tài khoản mới mặc định có quyền **Thành viên**.
3. Trong **Thêm món đồ**, nhập tên, chọn danh mục và phong cách. Danh mục mới gồm Áo, Quần/váy, Áo khoác, Đầm/set, Mũ, Túi và Giày; món cũ thuộc nhóm Phụ kiện có thể đổi sang Mũ hoặc Túi khi chỉnh sửa.
4. Chọn ảnh PNG, JPG hoặc WebP, tối đa 10 MB. Bấm **Tách nền**, chờ xử lý trong trình duyệt, xem trước ảnh PNG trong suốt rồi bấm **Lưu vào tủ**.
5. Ảnh đã xử lý được tải lên Cloudinary; MySQL chỉ lưu URL ảnh và thông tin món đồ.
6. Dùng ô tìm kiếm và các nút danh mục để lọc tủ. Mở từng món để chỉnh sửa hoặc xóa.
7. Vào **Mix & Match** để chọn áo/quần/mũ/túi/giày, lọc theo phong cách, phối ngẫu nhiên và lưu outfit. Nhóm phụ kiện chung đã được thay bằng slot Mũ và Túi riêng. Outfit đã lưu xuất hiện cả ở Home và Mix & Match.
8. Vào **Try-On Studio**. Chọn ảnh người mẫu đã lưu hoặc tải ảnh mới (JPEG/PNG/WebP, 400–8000 px mỗi chiều, tối đa 15 MB). Studio cảnh báo ảnh có thể mờ, độ phân giải thấp hoặc thiếu toàn thân; hãy kiểm tra khung hình trước khi chạy.
9. Chọn tối đa một món trong mỗi slot **Áo**, **Quần/váy**, **Áo khoác**, **Đầm/set**, **Mũ**, **Túi**, **Giày**. Chọn đầm/set sẽ bỏ áo và quần; chọn áo hoặc quần sẽ bỏ đầm/set. Nếu chọn giày, nên dùng ảnh toàn thân thấy rõ chân. Món cũ thuộc nhóm **Phụ kiện** cần đổi danh mục thành Mũ hoặc Túi trước khi dùng ở Try-On.
10. Theo dõi tiến trình ở bên dưới kết quả. Với Hugging Face, Leffa mặc quần áo tuần tự trước, sau đó Qwen phối tất cả phụ kiện trong một lần gọi. Gemini dùng chiến lược đang chọn trong `TRYON_STRATEGY`. Khi hoàn tất, dùng thanh trượt Trước/Sau, lưu lịch sử hoặc tải PNG.
11. `TRYON_PROVIDER=mock` chỉ mô phỏng hàng đợi và ghép ảnh theo vị trí ước tính; đây **không phải** kết quả AI photorealistic. Hugging Face có thể từ chối yêu cầu khi hết quota ZeroGPU hoặc Space đang ngủ/quá tải; hãy thử lại sau. Tab **3D View · Coming Soon** hiện là khung mở rộng, chưa chuyển ảnh sang mô hình.
12. Vào **Khám phá** để tìm catalog dùng chung. Catalog mới có thể trống; admin cần vào **Quản trị → Catalog**, chọn món đã tách nền trong tủ của admin và đưa vào catalog trước khi thành viên tìm/thêm được.
13. Vào **Cài đặt** để sửa tên, username, giới thiệu, tải ảnh đại diện lên Cloudinary, đổi giao diện sáng/tối hoặc đổi mật khẩu. Các thiết lập giao diện được lưu trên trình duyệt.
14. Bấm **Đăng xuất** để kết thúc phiên.

Lần đầu tách nền, trình duyệt tải model từ ứng dụng và có thể cần chờ tải xong; các lần sau được cache. Nếu ảnh đã có nền trong suốt, vẫn chọn ảnh và chạy bước tách nền trước khi lưu. Các ảnh người mẫu chỉ lưu URL Cloudinary trong MySQL và chỉ tài khoản sở hữu mới xem/chọn được.

## 6. Dùng thử phân quyền quản trị

1. Đăng nhập bằng tài khoản admin.
2. Bấm **Tài khoản** trong mục Quản trị để xem danh sách tối đa 100 tài khoản mới nhất.
3. Dùng **Cấp quyền admin** hoặc **Bỏ quyền admin** để thay đổi vai trò.
4. Dùng **Khóa** hoặc **Mở khóa** để bật/tắt quyền đăng nhập. Tài khoản bị khóa bị đăng xuất khỏi các phiên hiện có.
5. Admin không thể tự hạ quyền hoặc tự khóa mình; hệ thống cũng giữ lại ít nhất một admin đang hoạt động.
6. Vào **Catalog** để đưa ảnh đã tách nền từ tủ đồ admin lên catalog dùng chung hoặc gỡ sản phẩm khỏi catalog. Món đồ đã được thành viên thêm vào tủ riêng không bị xóa khi admin gỡ sản phẩm catalog.

Để thử cách ly dữ liệu, tạo tài khoản thành viên thứ hai và thêm một món đồ. Món đồ của tài khoản này không xuất hiện trong tủ của tài khoản khác.

Không thử nhiều lần đăng nhập sai bằng email admin thật: sau 5 lần sai liên tiếp, email đó bị giới hạn đăng nhập trong 15 phút.

## 7. Kiểm tra nhanh bằng API

Các request thay đổi dữ liệu cần gửi `Origin` cùng nguồn với ứng dụng và cookie phiên đăng nhập; trình duyệt tự xử lý cookie này.

| Endpoint | Quyền | Chức năng |
| --- | --- | --- |
| `POST /api/auth/register` | Chưa đăng nhập | Tạo tài khoản thành viên |
| `POST /api/auth/login` | Chưa đăng nhập | Đăng nhập |
| `GET /api/auth/session` | Công khai | Kiểm tra phiên hiện tại |
| `DELETE /api/auth/session` | Đã đăng nhập | Đăng xuất |
| `PATCH /api/auth/password` | Đã đăng nhập | Đổi mật khẩu |
| `GET|PATCH /api/auth/profile` | Đã đăng nhập | Xem và cập nhật hồ sơ |
| `POST /api/auth/avatar` | Đã đăng nhập | Tải ảnh đại diện lên Cloudinary |
| `GET /api/wardrobe` | Đã đăng nhập | Liệt kê món đồ của chính người dùng |
| `POST /api/wardrobe` | Đã đăng nhập | Thêm món đồ và tải ảnh lên Cloudinary |
| `PATCH /api/wardrobe/:id` | Đã đăng nhập | Chỉnh sửa món đồ của chính người dùng |
| `DELETE /api/wardrobe/:id` | Đã đăng nhập | Xóa mềm món đồ của chính người dùng |
| `GET /api/catalog` | Đã đăng nhập | Tìm trang phục trong catalog dùng chung |
| `POST /api/wardrobe/add-from-catalog` | Đã đăng nhập | Thêm bản sao ảnh PNG đã tách nền vào tủ riêng |
| `GET|POST /api/outfits`, `DELETE /api/outfits/:id` | Đã đăng nhập | Xem, lưu và xóa outfit của chính người dùng |
| `GET|POST /api/admin/catalog`, `DELETE /api/admin/catalog/:id` | Admin | Quản lý catalog dùng chung |
| `GET /api/admin/users` | Admin | Liệt kê tài khoản |
| `PATCH /api/admin/users/:id` | Admin | Đổi vai trò hoặc khóa/mở tài khoản |
| `GET /api/health` | Công khai | Kiểm tra kết nối MySQL |
| `GET|POST /api/person-images` | Đã đăng nhập | Liệt kê/tải ảnh người mẫu riêng tư |
| `POST /api/try-on` | Đã đăng nhập | Tạo tác vụ thử đồ bất đồng bộ trong BullMQ |
| `GET|PATCH /api/try-on/tasks/:id` | Đã đăng nhập | Xem tiến trình/kết quả và lưu lịch sử |
| `GET /api/try-on/history` | Đã đăng nhập | Liệt kê các set thử đã lưu |

API từ chối truy cập tủ đồ chưa đăng nhập (`401`) và từ chối thành viên gọi chức năng quản trị (`403`).

## 8. Chạy kiểm tra dự án

```powershell
npm run lint
npm run typecheck
npm run build
```

## 9. Xử lý sự cố thường gặp

- **Health check báo MySQL unavailable:** kiểm tra `docker compose ps`, chờ MySQL `healthy`, sau đó xem `docker compose logs --tail 100 web mysql`.
- **Thiếu `.local-certs\ca.pem`:** chạy `docker compose up -d mysql mysql-ca-export`, chờ `mysql-ca-export` báo `healthy`, rồi khởi động lại web.
- **MySQL từ chối mật khẩu:** xác nhận `DB_PASSWORD` khớp `MYSQL_PASSWORD` và các giá trị thuộc đúng volume MySQL đã khởi tạo. Đổi mật khẩu trong `.env` không tự đổi thông tin đăng nhập bên trong volume đang tồn tại.
- **Không tạo được admin:** kiểm tra cả `INITIAL_ADMIN_EMAIL` lẫn `INITIAL_ADMIN_PASSWORD`, và dùng mật khẩu tối thiểu 12 ký tự. Nếu đã có admin đang hoạt động, thay biến môi trường không đặt lại mật khẩu của tài khoản đó.
- **Upload Cloudinary thất bại:** kiểm tra đủ ba biến Cloudinary trong `.env`, xác nhận API secret còn hiệu lực và xem `docker compose logs --tail 100 web`.
- **Try-On báo không kết nối hàng đợi:** xác nhận `redis` báo `healthy` bằng `docker compose ps`; xem `docker compose logs --tail 100 redis web`.
- **Try-On báo thiếu `GEMINI_API_KEY`:** đặt khóa mới trong `.env` phía server, xác nhận `USE_MOCK_AI=false`, rồi chạy lại `docker compose up --build -d`. Không dùng khóa đã từng bị chia sẻ.
- **Gemini báo 429:** kiểm tra quota/rate limit, billing và project được liên kết với API key; xem `docker compose logs --tail 100 web`.
- **Gemini chặn ảnh bởi safety filter:** chọn ảnh người mẫu/trang phục tuân thủ chính sách và gửi lại yêu cầu.
- **Hugging Face báo hết ZeroGPU quota:** quota gắn với tài khoản/token HF; đợi quota được làm mới hoặc xác nhận `HF_TOKEN` đang dùng đúng tài khoản.
- **Space Leffa hoặc Qwen đang ngủ/quá tải:** đợi Space khởi động hoặc thử lại sau. Lỗi được trả về từ backend; không cần gọi Space trực tiếp từ trình duyệt/CORS.
- **Đổi cấu hình `.env` nhưng app không cập nhật:** chạy `docker compose up --build -d` để tạo lại container web.

Giữ `.env` ở máy cục bộ và chỉ triển khai ra Internet khi đã bật HTTPS, thiết lập sao lưu dữ liệu và quản lý thông tin đăng nhập an toàn.
