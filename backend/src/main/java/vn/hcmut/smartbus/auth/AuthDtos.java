package vn.hcmut.smartbus.auth;

import java.time.Instant;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public final class AuthDtos {

    private AuthDtos() {
    }

    public record LoginRequest(
            @NotBlank(message = "Nhập tên đăng nhập") @Size(max = 128, message = "Tên đăng nhập tối đa 128 ký tự") String username,
            @NotBlank(message = "Nhập mật khẩu") @Size(max = 128, message = "Mật khẩu tối đa 128 ký tự") String password) {
    }

    public record TokenResponse(String accessToken, Instant expiresAt, CurrentUser user) {
    }

    public record CurrentUser(String username, String displayName, Role role) {
        static CurrentUser of(UserAccount account) {
            return new CurrentUser(account.getUsername(), account.getDisplayName(), account.getRole());
        }
    }
}
