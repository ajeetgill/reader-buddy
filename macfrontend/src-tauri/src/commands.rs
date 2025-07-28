use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use tauri::{command, AppHandle, Manager};

#[derive(Debug, Serialize, Deserialize)]
pub struct FileInfo {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FileMetadata {
    pub size: u64,
    pub modified: u64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Preferences {
    pub theme: String,
    pub voice: String,
    pub speed: f32,
    pub volume: f32,
    pub crossfading_enabled: bool,
    pub buffer_size: u32,
}

#[command]
pub async fn open_file_dialog() -> Result<Option<String>, String> {
    // This will be handled by the frontend using Tauri's dialog API
    Ok(None)
}

#[command]
pub async fn read_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[command]
pub async fn get_file_metadata(path: String) -> Result<FileMetadata, String> {
    let metadata = fs::metadata(&path).map_err(|e| e.to_string())?;
    
    let modified = metadata
        .modified()
        .map_err(|e| e.to_string())?
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    
    Ok(FileMetadata {
        size: metadata.len(),
        modified,
    })
}

#[command]
pub async fn save_preferences(app: AppHandle, prefs: Preferences) -> Result<(), String> {
    let config_dir = app.path()
        .config_dir()
        .map_err(|e| e.to_string())?;
    
    let app_config_dir = config_dir.join("reader-buddy");
    fs::create_dir_all(&app_config_dir).map_err(|e| e.to_string())?;
    
    let prefs_path = app_config_dir.join("preferences.json");
    let json = serde_json::to_string_pretty(&prefs).map_err(|e| e.to_string())?;
    
    fs::write(prefs_path, json).map_err(|e| e.to_string())
}

#[command]
pub async fn load_preferences(app: AppHandle) -> Result<Preferences, String> {
    let config_dir = app.path()
        .config_dir()
        .map_err(|e| e.to_string())?;
    
    let prefs_path = config_dir.join("reader-buddy").join("preferences.json");
    
    if !prefs_path.exists() {
        // Return default preferences
        return Ok(Preferences {
            theme: "auto".to_string(),
            voice: "af_bella".to_string(),
            speed: 1.0,
            volume: 1.0,
            crossfading_enabled: true,
            buffer_size: 4096,
        });
    }
    
    let json = fs::read_to_string(prefs_path).map_err(|e| e.to_string())?;
    serde_json::from_str(&json).map_err(|e| e.to_string())
}

#[command]
pub async fn extract_pdf_text(_path: String) -> Result<String, String> {
    // TODO: Implement PDF text extraction
    // For now, return a placeholder
    Err("PDF extraction not yet implemented".to_string())
}

#[command]
pub async fn extract_epub_text(_path: String) -> Result<String, String> {
    // TODO: Implement EPUB text extraction
    // For now, return a placeholder
    Err("EPUB extraction not yet implemented".to_string())
}

#[command]
pub async fn extract_rtf_text(_path: String) -> Result<String, String> {
    // TODO: Implement RTF text extraction
    // For now, return a placeholder
    Err("RTF extraction not yet implemented".to_string())
}

#[command]
pub async fn export_audio_to_mp3(
    _audio_data: Vec<u8>,
    _output_path: String,
) -> Result<(), String> {
    // TODO: Implement MP3 export
    // For now, return a placeholder
    Err("MP3 export not yet implemented".to_string())
}

#[command]
pub async fn save_playlist(app: AppHandle, data: String) -> Result<String, String> {
    let downloads_dir = app.path()
        .download_dir()
        .map_err(|e| e.to_string())?;
    
    let timestamp = chrono::Local::now().format("%Y%m%d_%H%M%S");
    let filename = format!("reader_buddy_playlist_{}.json", timestamp);
    let save_path = downloads_dir.join(filename);
    
    fs::write(&save_path, data).map_err(|e| e.to_string())?;
    
    Ok(save_path.to_string_lossy().to_string())
}

#[command]
pub async fn get_files_in_directory(dir_path: String) -> Result<Vec<FileInfo>, String> {
    let path = Path::new(&dir_path);
    
    if !path.is_dir() {
        return Err("Not a directory".to_string());
    }
    
    let mut files = Vec::new();
    
    let entries = fs::read_dir(path).map_err(|e| e.to_string())?;
    
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let metadata = entry.metadata().map_err(|e| e.to_string())?;
        
        files.push(FileInfo {
            name: entry.file_name().to_string_lossy().to_string(),
            path: entry.path().to_string_lossy().to_string(),
            size: metadata.len(),
            is_dir: metadata.is_dir(),
        });
    }
    
    Ok(files)
}