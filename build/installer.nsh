; ClarityDesk Installer Script with Ollama Auto-Installation
; This script checks if Ollama is installed and automatically downloads/installs it if missing

!macro customInstall
    ; Check if Ollama is installed
    ClearErrors
    nsExec::ExecToStack 'where ollama'
    Pop $0
    Pop $1

    StrCpy $2 "false"  ; Ollama found flag

    ${If} $0 == 0
        ; Ollama found in PATH
        DetailPrint "Ollama found in system PATH"
        StrCpy $2 "true"
    ${Else}
        ; Check common installation locations
        ${If} ${FileExists} "$PROGRAMFILES\Ollama\ollama.exe"
            DetailPrint "Ollama found at: $PROGRAMFILES\Ollama\ollama.exe"
            StrCpy $2 "true"
        ${ElseIf} ${FileExists} "$LOCALAPPDATA\Programs\Ollama\ollama.exe"
            DetailPrint "Ollama found at: $LOCALAPPDATA\Programs\Ollama\ollama.exe"
            StrCpy $2 "true"
        ${EndIf}
    ${EndIf}

    ${If} $2 == "false"
        ; Ollama not found - offer to download and install
        DetailPrint "Ollama not detected on system"
        MessageBox MB_YESNO|MB_ICONQUESTION \
            "Ollama Required$\n$\n\
            ClarityDesk requires Ollama to function properly.$\n$\n\
            Ollama is not currently installed on your system.$\n$\n\
            Would you like to download and install Ollama now?$\n$\n\
            (Ollama will be downloaded from https://ollama.com)" \
            IDYES downloadOllama IDNO skipOllama

        downloadOllama:
            DetailPrint "Downloading Ollama installer..."

            ; Use PowerShell to download Ollama
            nsExec::ExecToLog 'powershell -NoProfile -ExecutionPolicy Bypass -Command "& {[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri \"https://ollama.com/download/OllamaSetup.exe\" -OutFile \"$TEMP\OllamaSetup.exe\"}"'
            Pop $3

            ${If} $3 == 0
                DetailPrint "Download successful, installing Ollama..."

                ; Run Ollama installer
                nsExec::ExecToLog '"$TEMP\OllamaSetup.exe" /S'
                Pop $4

                ${If} $4 == 0
                    DetailPrint "Ollama installed successfully"
                    MessageBox MB_OK|MB_ICONINFORMATION "Ollama has been installed successfully!"
                ${Else}
                    DetailPrint "Ollama installation returned code: $4"
                    MessageBox MB_OK|MB_ICONINFORMATION \
                        "Ollama installation completed. If you encounter any issues, please visit https://ollama.com for manual installation."
                ${EndIf}

                ; Clean up installer
                Delete "$TEMP\OllamaSetup.exe"
            ${Else}
                DetailPrint "Failed to download Ollama"
                MessageBox MB_OK|MB_ICONEXCLAMATION \
                    "Failed to download Ollama.$\n$\n\
                    Please download it manually from https://ollama.com"
            ${EndIf}
            Goto ollamaEnd

        skipOllama:
            DetailPrint "User chose to skip Ollama installation"
            MessageBox MB_OK|MB_ICONWARNING \
                "ClarityDesk has been installed, but requires Ollama to function.$\n$\n\
                Please download and install Ollama from https://ollama.com before using ClarityDesk."
            Goto ollamaEnd

        ollamaEnd:
    ${Else}
        DetailPrint "Ollama is already installed - skipping installation"
    ${EndIf}
!macroend
