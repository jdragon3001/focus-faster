import SwiftUI

struct SubStepInputView: View {
    @Binding var texts: [String]
    let onAdd: () -> Void
    let onRemove: (Int) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: FocusSpacing.sm) {
            Text("Sub-steps")
                .font(FocusFont.caption())
                .foregroundStyle(FocusColor.textSecondary)

            ForEach(Array(texts.enumerated()), id: \.offset) { index, _ in
                HStack(spacing: FocusSpacing.sm) {
                    // Step number
                    Text("\(index + 1)")
                        .font(FocusFont.caption(12))
                        .foregroundStyle(FocusColor.textMuted)
                        .frame(width: 20)

                    TextField(
                        "What needs to happen?",
                        text: $texts[index]
                    )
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

                    // Remove button
                    if texts.count > 1 || !texts[index].isEmpty {
                        Button {
                            onRemove(index)
                        } label: {
                            Image(systemName: "minus.circle")
                                .font(.system(size: 18))
                                .foregroundStyle(FocusColor.textMuted)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            // Add step button
            Button {
                onAdd()
            } label: {
                HStack(spacing: FocusSpacing.sm) {
                    Image(systemName: "plus")
                        .font(.system(size: 12))

                    Text("Add step")
                        .font(FocusFont.caption())
                }
                .foregroundStyle(FocusColor.accentBlue)
                .padding(.top, FocusSpacing.xs)
            }
            .buttonStyle(.plain)
        }
    }
}
