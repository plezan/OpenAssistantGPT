import * as z from "zod"
import { fileTypes as codeFile } from "@/lib/validations/codeInterpreter"
import { fileTypes as searchFile } from "@/lib/validations/fileSearch"

const validExtensions = [...codeFile, ...searchFile]

export const fileUploadSchema = z.object({
    filename: z.string()
        .min(1, "Filename is required")
        .refine(
            (filename) => {
                const extension = filename.split('.').pop()?.toLowerCase()
                return extension && validExtensions.includes(extension)
            },
            {
                message: `File extension must be one of: ${validExtensions.join(', ')}`
            }
        ),
    content: z.string()
        .min(1, "File content is required")
        .refine(
            (content) => {
                try {
                    // Validate that content is valid base64
                    Buffer.from(content, 'base64')
                    return true
                } catch {
                    return false
                }
            },
            {
                message: "Content must be valid base64 encoded data"
            }
        ),
})

export const fileUpdateSchema = fileUploadSchema

export const fileQuerySchema = z.object({
    limit: z.string().optional().transform((val) => {
        if (!val) return undefined
        const num = parseInt(val, 10)
        return isNaN(num) ? undefined : Math.min(Math.max(num, 1), 100)
    }),
    offset: z.string().optional().transform((val) => {
        if (!val) return undefined
        const num = parseInt(val, 10)
        return isNaN(num) ? undefined : Math.max(num, 0)
    }),
})

export type FileUpload = z.infer<typeof fileUploadSchema>
export type FileUpdate = z.infer<typeof fileUpdateSchema>
export type FileQuery = z.infer<typeof fileQuerySchema>