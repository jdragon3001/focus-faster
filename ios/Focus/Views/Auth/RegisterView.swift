import SwiftUI

struct RegisterView: View {
    @Bindable var authVM: AuthViewModel
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focusedField: Field?

    private enum Field: Hashable {
        case email, password
    }

    var body: some View {
        ZStack {
            FocusColor.bgApp.ignoresSafeArea()

            ScrollView {
                VStack(spacing: FocusSpacing.xl) {
                    Spacer()
                        .frame(height: 60)

                    // Header
                    VStack(spacing: FocusSpacing.sm) {
                        Text("Create Account")
                            .font(FocusFont.title(32))
                            .foregroundStyle(FocusColor.textPrimary)

                        Text("Get started with Focus")
                            .font(FocusFont.body())
                            .foregroundStyle(FocusColor.textMuted)
                    }

                    // Form
                    VStack(spacing: FocusSpacing.lg) {
                        // Email
                        VStack(alignment: .leading, spacing: FocusSpacing.xs) {
                            Text("Email")
                                .font(FocusFont.caption())
                                .foregroundStyle(FocusColor.textSecondary)

                            TextField("", text: $authVM.email)
                                .textFieldStyle(.plain)
                                .font(FocusFont.body())
                                .foregroundStyle(FocusColor.textPrimary)
                                .padding(FocusSpacing.md)
                                .background(FocusColor.bgPrimary)
                                .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
                                .overlay(
                                    RoundedRectangle(cornerRadius: FocusRadius.sm)
                                        .stroke(FocusColor.border, lineWidth: 1)
                                )
                                .textContentType(.emailAddress)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .keyboardType(.emailAddress)
                                .focused($focusedField, equals: .email)
                                .submitLabel(.next)
                                .onSubmit { focusedField = .password }
                        }

                        // Password
                        VStack(alignment: .leading, spacing: FocusSpacing.xs) {
                            Text("Password")
                                .font(FocusFont.caption())
                                .foregroundStyle(FocusColor.textSecondary)

                            SecureField("", text: $authVM.password)
                                .textFieldStyle(.plain)
                                .font(FocusFont.body())
                                .foregroundStyle(FocusColor.textPrimary)
                                .padding(FocusSpacing.md)
                                .background(FocusColor.bgPrimary)
                                .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
                                .overlay(
                                    RoundedRectangle(cornerRadius: FocusRadius.sm)
                                        .stroke(FocusColor.border, lineWidth: 1)
                                )
                                .textContentType(.newPassword)
                                .focused($focusedField, equals: .password)
                                .submitLabel(.go)
                                .onSubmit {
                                    Task { await authVM.signUp() }
                                }

                            Text("Must be at least 6 characters")
                                .font(FocusFont.caption(11))
                                .foregroundStyle(FocusColor.textMuted)
                        }
                    }

                    // Error
                    if let error = authVM.errorMessage {
                        Text(error)
                            .font(FocusFont.caption())
                            .foregroundStyle(FocusColor.accentRose)
                            .multilineTextAlignment(.center)
                    }

                    // Create Account Button
                    Button {
                        Task { await authVM.signUp() }
                    } label: {
                        Group {
                            if authVM.isLoading {
                                ProgressView()
                                    .tint(FocusColor.textOnAccent)
                            } else {
                                Text("Create Account")
                                    .font(FocusFont.heading(16))
                            }
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, FocusSpacing.md)
                        .background(FocusColor.accentBlue)
                        .foregroundStyle(FocusColor.textOnAccent)
                        .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
                    }
                    .disabled(authVM.isLoading)

                    // Back to sign in
                    Button {
                        dismiss()
                    } label: {
                        HStack(spacing: FocusSpacing.xs) {
                            Text("Already have an account?")
                                .foregroundStyle(FocusColor.textMuted)
                            Text("Sign In")
                                .foregroundStyle(FocusColor.accentBlue)
                        }
                        .font(FocusFont.caption())
                    }
                }
                .padding(.horizontal, FocusSpacing.xl)
            }
        }
    }
}
