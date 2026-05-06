import SwiftUI

struct LoginView: View {
    @Bindable var authVM: AuthViewModel
    @State private var showRegister = false
    @FocusState private var focusedField: Field?

    private enum Field: Hashable {
        case email, password
    }

    var body: some View {
        VStack(spacing: 0) {
            Spacer()

            VStack(spacing: FocusSpacing.xl) {
                VStack(spacing: FocusSpacing.md) {
                    Text("Focus")
                        .font(.system(size: 36, weight: .bold))
                        .foregroundStyle(FocusColor.textPrimary)

                    Text("Sign in to continue")
                        .font(.system(size: 15))
                        .foregroundStyle(FocusColor.textMuted)
                }

                VStack(spacing: FocusSpacing.lg) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Email")
                            .font(.system(size: 12))
                            .foregroundStyle(FocusColor.textSecondary)

                        TextField("", text: $authVM.email)
                            .textFieldStyle(.plain)
                            .font(.system(size: 15))
                            .foregroundStyle(FocusColor.textPrimary)
                            .padding(14)
                            .background(FocusColor.bgSecondary)
                            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
                            .textContentType(.emailAddress)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.emailAddress)
                            .focused($focusedField, equals: .email)
                            .submitLabel(.next)
                            .onSubmit { focusedField = .password }
                    }

                    VStack(alignment: .leading, spacing: 6) {
                        Text("Password")
                            .font(.system(size: 12))
                            .foregroundStyle(FocusColor.textSecondary)

                        SecureField("", text: $authVM.password)
                            .textFieldStyle(.plain)
                            .font(.system(size: 15))
                            .foregroundStyle(FocusColor.textPrimary)
                            .padding(14)
                            .background(FocusColor.bgSecondary)
                            .clipShape(RoundedRectangle(cornerRadius: FocusRadius.sm))
                            .textContentType(.password)
                            .focused($focusedField, equals: .password)
                            .submitLabel(.go)
                            .onSubmit {
                                Task { await authVM.signIn() }
                            }
                    }
                }

                if let error = authVM.errorMessage {
                    Text(error)
                        .font(.system(size: 13))
                        .foregroundStyle(FocusColor.accentRose)
                        .multilineTextAlignment(.center)
                }

                Button {
                    Task { await authVM.signIn() }
                } label: {
                    Group {
                        if authVM.isLoading {
                            ProgressView()
                                .tint(FocusColor.textOnAccent)
                        } else {
                            Text("Sign In")
                                .font(.system(size: 16, weight: .semibold))
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 14)
                    .background(FocusColor.accentBlue)
                    .foregroundStyle(FocusColor.textOnAccent)
                    .clipShape(RoundedRectangle(cornerRadius: FocusRadius.md))
                }
                .disabled(authVM.isLoading)

                Button {
                    showRegister = true
                } label: {
                    HStack(spacing: 4) {
                        Text("Don't have an account?")
                            .foregroundStyle(FocusColor.textMuted)
                        Text("Create Account")
                            .foregroundStyle(FocusColor.accentBlue)
                    }
                    .font(.system(size: 13))
                }
            }
            .padding(.horizontal, 28)

            Spacer()
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(FocusColor.bgApp)
        .ignoresSafeArea(edges: .all)
        .sheet(isPresented: $showRegister) {
            RegisterView(authVM: authVM)
                .presentationDetents([.large])
        }
    }
}
