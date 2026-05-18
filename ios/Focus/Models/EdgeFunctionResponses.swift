import Foundation

struct TranscribeResponse: Codable {
    let transcript: String
    let logEntry: LogEntry

    enum CodingKeys: String, CodingKey {
        case transcript
        case logEntry = "logEntry"
    }
}

struct VoiceCommandAction: Codable {
    let action: String
    let title: String?
    let taskId: String?
    let groupId: String?
    let text: String?
    let name: String?
    let position: Int?
    let groupName: String?
    let newName: String?
    let color: String?
    let description: String?
    let substeps: [String]?
    let tasks: [String]?
    let message: String?

    enum CodingKeys: String, CodingKey {
        case action, title, text, name, position, color, description, substeps, tasks, message
        case taskId = "task_id"
        case groupId = "group_id"
        case groupName = "group_name"
        case newName = "new_name"
    }
}

struct VoiceCommandResponse: Codable {
    let commandId: String
    let transcript: String
    let actions: [VoiceCommandAction]
    let summary: String

    enum CodingKeys: String, CodingKey {
        case commandId = "commandId"
        case transcript, actions, summary
    }
}

struct NewTaskResponse: Codable {
    let task: FocusTask
    let transcript: String
}

struct ReportSummaryResponse: Codable {
    let summary: String?
}
