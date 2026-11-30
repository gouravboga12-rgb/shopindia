import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, UploadCloud, FileText, CheckCircle2, ShieldAlert, Camera, ArrowRight, Loader2, AlertCircle } from 'lucide-react';

export interface PrescriptionData {
  prescriptionUrl: string;
  fileName: string;
  patientName: string;
  patientAge?: string;
  notes?: string;
}

interface PrescriptionUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  productName?: string;
  isRequired?: boolean;
  onUploadSuccess?: (data: PrescriptionData) => void;
  onSkip?: () => void;
}

export const PrescriptionUploadModal: React.FC<PrescriptionUploadModalProps> = ({
  isOpen,
  onClose,
  productName,
  isRequired = true,
  onUploadSuccess,
  onSkip,
}) => {
  const [fileName, setFileName] = useState<string | null>(null);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [doctorNotes, setDoctorNotes] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  if (!isOpen) return null;

  const uploadFile = async (file: File) => {
    setFileName(file.name);
    setUploadError(null);
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append('prescription', file);

      const rawBase = import.meta.env.VITE_API_URL || '/api';
      const base = rawBase.replace(/\/$/, '');
      const res = await fetch(`${base}/orders/upload-prescription`, {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Failed to upload prescription to server');
      }

      const data = await res.json();
      if (data.url) {
        setUploadedUrl(data.url);
      } else {
        throw new Error('Server did not return a valid prescription URL');
      }
    } catch (err: any) {
      console.error('[Rx Upload Error]:', err);
      setUploadError(err.message || 'File upload failed. Please try again.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      uploadFile(e.target.files[0]);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      uploadFile(e.dataTransfer.files[0]);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadedUrl && !fileName) return;

    setIsSubmitted(true);
    setTimeout(() => {
      onUploadSuccess?.({
        prescriptionUrl: uploadedUrl || '',
        fileName: fileName || 'prescription.jpg',
        patientName: patientName.trim() || 'Self',
        patientAge: patientAge.trim() || undefined,
        notes: doctorNotes.trim() || undefined,
      });
      setIsSubmitted(false);
      onClose();
    }, 700);
  };

  const handleSkipClick = () => {
    if (onSkip) {
      onSkip();
    } else {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ duration: 0.2 }}
          className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden border border-emerald-100 flex flex-col max-h-[90vh]"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-700 text-white">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-white/15 rounded-xl backdrop-blur-md">
                <FileText className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="text-lg font-bold">
                  {isRequired ? 'Upload Prescription (Rx Required)' : 'Upload Prescription (Optional)'}
                </h3>
                <p className="text-xs text-emerald-100">
                  {productName ? `For: ${productName}` : 'Doctor prescription review'}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 text-white/80 hover:text-white rounded-full hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Form Content */}
          <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4 flex-1 text-slate-800">
            {/* Regulatory Notice */}
            <div className={`flex items-start gap-3 p-3.5 rounded-2xl border text-xs ${
              isRequired 
                ? 'bg-amber-50 border-amber-200/80 text-amber-900' 
                : 'bg-emerald-50/80 border-emerald-200/80 text-emerald-900'
            }`}>
              <ShieldAlert className={`w-4 h-4 shrink-0 mt-0.5 ${isRequired ? 'text-amber-600' : 'text-emerald-600'}`} />
              <span>
                {isRequired
                  ? 'A valid doctor prescription is required by pharmacy regulations before this medicine can be dispatched.'
                  : 'If you have a doctor prescription or medical receipt, upload it below for our pharmacist to verify.'}
              </span>
            </div>

            {/* Drag & Drop Upload Zone */}
            <div
              onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-2xl p-5 text-center transition-all ${
                isDragging
                  ? 'border-emerald-500 bg-emerald-50/60 scale-[0.99]'
                  : uploadedUrl
                  ? 'border-emerald-500 bg-emerald-50/30'
                  : 'border-slate-300 hover:border-emerald-400 bg-slate-50/60'
              }`}
            >
              <input
                type="file"
                id="prescription-file"
                accept="image/*,.pdf"
                className="hidden"
                disabled={isUploading}
                onChange={handleFileChange}
              />
              <label htmlFor="prescription-file" className="cursor-pointer flex flex-col items-center gap-2">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-sm ${
                  isUploading ? 'bg-amber-100 text-amber-700' : uploadedUrl ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'
                }`}>
                  {isUploading ? (
                    <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
                  ) : uploadedUrl ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                  ) : (
                    <UploadCloud className="w-6 h-6" />
                  )}
                </div>

                {isUploading ? (
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-amber-800">Uploading prescription...</p>
                    <p className="text-xs text-amber-600">Encrypting and uploading securely</p>
                  </div>
                ) : uploadedUrl ? (
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-emerald-800 break-all">✓ {fileName}</p>
                    <p className="text-xs text-emerald-600 font-semibold">Prescription attached! Tap to replace</p>
                  </div>
                ) : (
                  <>
                    <p className="text-sm font-semibold text-slate-700">
                      Tap to upload or drag & drop doctor prescription
                    </p>
                    <p className="text-xs text-slate-500">Supports JPG, PNG, PDF up to 10MB</p>
                    <div className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-100/70 px-3 py-1 rounded-full mt-1">
                      <Camera className="w-3.5 h-3.5" /> Take photo or select file
                    </div>
                  </>
                )}
              </label>
            </div>

            {uploadError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700 font-medium">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{uploadError}</span>
              </div>
            )}

            {/* Patient Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Patient Full Name</label>
                <input
                  type="text"
                  placeholder="e.g. Ramesh Kumar"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Patient Age (Optional)</label>
                <input
                  type="number"
                  placeholder="e.g. 35"
                  value={patientAge}
                  onChange={(e) => setPatientAge(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>
            </div>

            {/* Special Instructions / Doctor notes */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Doctor / Pharmacy Note (Optional)</label>
              <input
                type="text"
                placeholder="e.g. Prescribed by Dr. Rao for 5 days"
                value={doctorNotes}
                onChange={(e) => setDoctorNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>

            {/* Action Buttons */}
            <div className="pt-2 flex flex-col gap-2">
              <button
                type="submit"
                disabled={!uploadedUrl || isUploading || isSubmitted}
                className={`w-full py-3.5 px-5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all ${
                  uploadedUrl && !isUploading && !isSubmitted
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/25 hover:shadow-emerald-500/40 cursor-pointer'
                    : isSubmitted
                    ? 'bg-emerald-700 text-white cursor-wait'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                {isSubmitted ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 animate-bounce text-white" />
                    Attached to Order!
                  </>
                ) : (
                  <>
                    Attach Prescription & Proceed
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              {!isRequired && (
                <button
                  type="button"
                  onClick={handleSkipClick}
                  className="w-full py-2.5 text-xs font-bold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer text-center"
                >
                  Proceed without Prescription
                </button>
              )}
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
