# Mail Assistant 请求签名规范

| 项目     | 内容                                    |
| -------- | --------------------------------------- |
| 规范标识 | `MAIL-SIG-V1`                           |
| 适用接口 | `/api/v1/*`（所有 Bearer Token 请求）   |
| 算法     | ECDSA P-256 (`secp256r1`) + SHA-256     |
| 编码     | Base64URL（RFC 4648 §5，不带 `=` 填充） |

---

## 1. 概述与安全目标

客户端在绑定设备（创建 API Token）时在本地生成一对 **NIST P-256** 密钥对（私钥不可导出），并将 65 字节非压缩公钥提交给服务端与该 Token 绑定。此后所有携带 `Authorization: Bearer <token>` 的 `/api/v1/*` 请求都必须附带由该设备私钥计算的请求签名。

- **防令牌盗用**：即使 Bearer Token 泄露，未持有设备私钥的第三方无法发起有效请求。
- **防篡改与防重放**：请求方法、路径与查询串、原始请求体字节、令牌本身均被签名覆盖，配合 ±5 分钟时间窗和单次有效的随机串（Nonce）阻止重放。
- **管理面与数据面物理隔离**：`/api/v1/*` **只接受** `Bearer + MAIL-SIG-V1` 签名认证（不回退 Cookie）；设备首次配对与 Token 签发通过 Web 管理面 `POST /dashboard/api/tokens`（由 Cloudflare Access + 同源校验保护）完成；Cloudflare Zero Trust Access 仅需保护 `/dashboard*`，避免在边缘拦截原生 App 请求。
- **主动退登**：客户端退出登录时可调用已签名的 `POST /api/v1/auth/logout` 立即吊销当前令牌并销毁本地私钥。

---

## 2. 设备密钥与绑定

- **算法**：NIST P-256（`secp256r1`），ECDSA / SHA-256。
- **私钥存储**：
  - **iOS / macOS**：优先使用 `SecureEnclave.P256.Signing.PrivateKey`（不支持时降级到 Keychain 中的 `P256.Signing.PrivateKey`）。
  - **Web**：`crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])`，保存于 IndexedDB。
- **公钥格式**：65 字节非压缩点 `0x04 || X || Y` 的 Base64URL 编码（无 `=`）。
  - iOS：`publicKey.x963Representation`
  - Web：`crypto.subtle.exportKey("raw", publicKey)`
- **绑定接口**：管理面 `POST /dashboard/api/tokens`（通过 Cloudflare Access 保护），或由持有 `admin` 权限的已签名令牌调用 `POST /api/v1/tokens`，请求体必填 `devicePublicKey`。

### AI 速览权限

| 请求                             | 令牌所需权限                |
| -------------------------------- | --------------------------- |
| `GET /api/v1/glance`             | `mail:read`                 |
| `POST /api/v1/glance/refresh`    | `mail:read` 和 `mail:write` |
| `PATCH /api/v1/glance/todos/:id` | `mail:read` 和 `mail:write` |

刷新和更新待办会返回邮件内容或来源信息，因此需要同时具备读写权限。`admin` 令牌可以访问以上接口。关闭收到新邮件时的自动更新后，仍可手动刷新。

---

## 3. 请求头与规范字符串

### 3.1 签名请求头

| 请求头             | 取值要求                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `X-Mail-Timestamp` | 签名时刻 Unix 时间戳（秒），十进制整数且不含前导零，如 `1764583200`。                          |
| `X-Mail-Nonce`     | 每次请求唯一随机串，长度 16–64，字符限于 `A-Z` `a-z` `0-9` `-` `_`（推荐 18 字节 Base64URL）。 |
| `X-Mail-Signature` | 64 字节定长 `r \|\| s` 签名值的 Base64URL 编码（**不得**使用 ASN.1 DER 编码）。                |

### 3.2 规范字符串（7 行，LF `\n` 分隔，末尾无换行）

```text
MAIL-SIG-V1
<HTTP 方法大写>
<请求目标（pathname + search，与实际发送逐字节一致）>
<X-Mail-Timestamp>
<X-Mail-Nonce>
<SHA-256(原始请求体字节) 的 Base64URL>
<SHA-256(Bearer Token 字符串，不含 "Bearer ") 的 Base64URL>
```

> 请求体为空时，第 6 行固定为 `47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU`。

### 3.3 客户端签名示例

- **iOS (CryptoKit)**：

  ```swift
  let sig = try privateKey.signature(for: Data(canonical.utf8)).rawRepresentation
  ```
- **Web / TypeScript (Web Crypto API)**：

  ```ts
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    privateKey,
    new TextEncoder().encode(canonical),
  );
  ```

---

## 4. 服务端校验顺序与错误码

服务端严格按以下顺序校验，并在所有响应中附带 `X-Request-Id` 便于日志排查：

1. Bearer Token 有效（未吊销、未过期）→ 失败返回 `401`，`details.reason = "SESSION_ENDED"`。
2. Token 已绑定设备公钥 → 失败返回 `401`，`details.reason = "DEVICE_BINDING_REQUIRED"`。
3. 三个签名头齐全且格式合法 → 缺失返回 `401` `SIGNATURE_MISSING`，格式或验签失败返回 `401` `SIGNATURE_INVALID`。
4. 时间戳偏差不超过 ±300 秒 → 超出返回 `401` `CLOCK_SKEW`，并在 `details.metadata.server_time` 返回服务端当前 Unix 秒数供客户端计算时钟偏移。
5. 请求体不超过大小限制 → 超限返回 `413 PAYLOAD_TOO_LARGE`。
6. ECDSA P-256 / SHA-256 验签通过 → 失败返回 `401` `SIGNATURE_INVALID`。
7. Nonce 在该 Token 下未被使用 → 已使用返回 `401` `NONCE_REPLAYED`；防重放存储异常时**故障关闭（fail-closed）**，返回 `503` `SIGNATURE_CHECK_UNAVAILABLE`。

> 重试任何请求时，必须重新生成 `X-Mail-Nonce`、更新 `X-Mail-Timestamp` 并重新签名。
